/**
 * API Service Layer
 *
 * All functions use real backend endpoints through http-client.ts
 * The http-client handles auth tokens, token refresh, and error handling.
 */

import type { AuthResponse, ResumeData, SavedCV, User, WorkExperience } from '../types/resume';
import { http, HttpError } from './http-client';
import { ENDPOINTS } from '../config/api.config';
import { normalizeUploadedResume } from './resumeUpload';
import { getApiErrorMessage, getSignupErrorMessage } from './apiErrorMessages';
import { serializeWorkExperienceForAI } from './aiSuggestionContext';
import { sanitizeResumePayload } from './payloadSanitizer';
import {
  parseSignupTokens,
  parseVerificationPending,
  classifyResendReason,
  classifyVerifyReason,
  SEND_FAILED_MESSAGE,
  SignupOtpError,
  type SignupResult,
  type SignupTokens,
  type VerificationPending,
} from './signupVerification';
import { emptyCreditBalance } from './creditBalance';
import { normalizeSavedCV } from './savedCvNormalizer';

export { SignupOtpError };
export type { SignupResult, SignupTokens, VerificationPending };

// Custom error for when resume is not found on backend
export class ResumeNotFoundError extends Error {
  public readonly resumeId: string;

  constructor(resumeId: string) {
    super(`CV not found on backend. Would you like to convert it to a new CV?`);
    this.name = 'ResumeNotFoundError';
    this.resumeId = resumeId;
  }
}

// Custom error for when user is not authorized (401)
export class UnauthorizedError extends Error {
  constructor() {
    super('Please log in to save your CV');
    this.name = 'UnauthorizedError';
  }
}

// ─── Auth ────────────────────────────────────────────────────────────────────

export interface SignupData {
  email: string;
  password: string;
  /** Terms version the user agreed to. Stored on the account (backend field to confirm). */
  termsVersion?: string;
  /** ISO 8601 time of the agreement. */
  termsAcceptedAt?: string;
}

/** Reason text from an error body; the backend sends it as `reason` (fallback: `message`). */
function getReason(error: HttpError): string {
  const data = error.data as { reason?: unknown; message?: unknown } | null;
  if (typeof data?.reason === 'string' && data.reason.trim()) return data.reason;
  if (typeof data?.message === 'string' && data.message.trim()) return data.message;
  return error.message;
}

/**
 * Public signup. Returns tokens (201, verification off) or a pending verification (202, verification on).
 * Login, admin/expert signups and password reset do not use this path.
 */
export async function registerUser(data: SignupData): Promise<SignupResult> {
  try {
    const response = await http.post(ENDPOINTS.SIGNUP, data);
    const pending = parseVerificationPending(response);
    if (pending) return pending;

    const tokens = parseSignupTokens(response);
    if (tokens) return tokens;

    throw new Error('Signup failed. Please try again.');
  } catch (error) {
    if (error instanceof HttpError) {
      if (error.status === 503) throw new SignupOtpError('send_failed', SEND_FAILED_MESSAGE);
      throw new Error(getSignupErrorMessage(error));
    }
    throw error;
  }
}

/** Confirms the emailed code. A 201 returns the same tokens as a normal signup. */
export async function verifySignupOtp(verificationId: string, otp: string): Promise<SignupTokens> {
  try {
    const response = await http.post(ENDPOINTS.SIGNUP_VERIFY, { verificationId, otp });
    const tokens = parseSignupTokens(response);
    if (!tokens) throw new Error('Verification failed. Please try again.');
    return tokens;
  } catch (error) {
    if (error instanceof HttpError) {
      if (error.status === 400) {
        const reason = getReason(error);
        throw new SignupOtpError(classifyVerifyReason(reason), reason);
      }
      throw new SignupOtpError('other', 'Verification failed. Please try again.');
    }
    throw error;
  }
}

/** Sends a new code. Each new code replaces the previous one. */
export async function resendSignupOtp(verificationId: string): Promise<VerificationPending> {
  try {
    const response = await http.post(ENDPOINTS.SIGNUP_RESEND, { verificationId });
    const pending = parseVerificationPending(response);
    if (!pending) throw new Error('Could not send a new code. Please try again.');
    return pending;
  } catch (error) {
    if (error instanceof HttpError) {
      if (error.status === 503) throw new SignupOtpError('send_failed', SEND_FAILED_MESSAGE);
      if (error.status === 400) {
        const reason = getReason(error);
        throw new SignupOtpError(classifyResendReason(reason), reason);
      }
      throw new SignupOtpError('other', 'Could not send a new code. Please try again.');
    }
    throw error;
  }
}

export async function loginJobSeeker(email: string, password: string): Promise<AuthResponse> {
  try {
    const response = (await http.post(ENDPOINTS.LOGIN, { email, password })) as {
      accessToken: string;
      refreshToken: string;
      user: User;
    };
    return {
      token: response.accessToken,
      refreshToken: response.refreshToken,
      user: response.user,
    };
  } catch (error) {
    if (error instanceof HttpError) {
      throw new Error(
        (error.data as { message?: string })?.message || 'Invalid email or password.'
      );
    }
    throw error;
  }
}

export async function initiatePasswordReset(email: string): Promise<string> {
  try {
    const response = (await http.post(ENDPOINTS.PASSWORD_RESET_INITIATE, { email })) as {
      message?: string;
    };

    return response.message || 'If an account exists for that email, a password reset link has been sent.';
  } catch (error) {
    if (error instanceof HttpError) {
      throw new Error(
        (error.data as { message?: string })?.message ||
        'We could not request a password reset right now. Please try again.'
      );
    }
    throw error;
  }
}

export async function logoutUser(): Promise<void> {
  // Logout is called from AuthContext with user ID
  // No need for separate function here
}

// ─── CV Builder ──────────────────────────────────────────────────────────────

type BuilderStepPayload = Partial<ResumeData> & { aiConversationId?: string | null };

// Builder-only tags and blank placeholder entries never reach the backend; unset dates are omitted.
function toBackendPayload<T extends BuilderStepPayload>(data: T): T {
  return sanitizeResumePayload(data);
}

export async function saveBuilderStep(resumeId: string, data: BuilderStepPayload): Promise<string> {
  try {
    console.log(`[API] saveBuilderStep called with resumeId: "${resumeId}"`);
    const resumeData = toBackendPayload(data);
    delete resumeData.aiConversationId;

    if (!resumeId) {
      // Create new resume
      console.log('[API] No resumeId in saveBuilderStep, creating new resume');
      const response = (await http.post(ENDPOINTS.CREATE_RESUME, { ...resumeData, isDraft: true })) as { id: string };
      console.log(`[API] saveBuilderStep created new resume with ID: ${response.id}`);
      return response.id;
    } else {
      // Update existing resume
      console.log(`[API] Updating existing resume ${resumeId} in saveBuilderStep`);
      await http.patch(ENDPOINTS.UPDATE_RESUME(resumeId), { ...resumeData, isDraft: true });
      console.log(`[API] saveBuilderStep updated resume ${resumeId} successfully`);
      return resumeId;
    }
  } catch (error) {
    if (error instanceof HttpError) {
      console.error(`[API] saveBuilderStep failed with HTTP ${error.status}:`, error.message);
      throw new Error('Failed to save CV. Please try again.');
    }
    console.error('[API] saveBuilderStep unexpected error:', error);
    throw error;
  }
}

export async function convertResumeToNew(data: ResumeData): Promise<{ cvId: string }> {
  try {
    console.log('[API] Converting resume to new via POST');
    const cleanData: ResumeData = {
      contactDetails: data.contactDetails,
      linkedinProfile: data.linkedinProfile || '',
      portfolioLinks: data.portfolioLinks || [],
      professionalSummary: data.professionalSummary || '',
      skills: data.skills || [],
      workExperience: data.workExperience || [],
      education: data.education || [],
      relevantCourseWork: data.relevantCourseWork || '',
      certifications: data.certifications || [],
      references: data.references || [],
      languages: data.languages || [],
      awards: data.awards || [],
      hobbies: data.hobbies || [],
    };

    const response = (await http.post(ENDPOINTS.CREATE_RESUME, { ...toBackendPayload(cleanData), isDraft: false })) as { id: string };
    console.log(`[API] Resume converted to new with ID: ${response.id}`);
    return { cvId: response.id };
  } catch (error) {
    if (error instanceof HttpError) {
      const message = (error.data as { message?: string })?.message || 'Failed to create new CV.';
      console.error('[API] convertResumeToNew failed:', message);
      throw new Error(message);
    }
    throw error;
  }
}

export async function submitCV(resumeId: string, data: ResumeData): Promise<{ cvId: string }> {
  try {
    // Clean data to only include ResumeData fields
    const cleanData: ResumeData = {
      contactDetails: data.contactDetails,
      linkedinProfile: data.linkedinProfile || '',
      portfolioLinks: data.portfolioLinks || [],
      professionalSummary: data.professionalSummary || '',
      skills: data.skills || [],
      workExperience: data.workExperience || [],
      education: data.education || [],
      relevantCourseWork: data.relevantCourseWork || '',
      certifications: data.certifications || [],
      references: data.references || [],
      languages: data.languages || [],
      awards: data.awards || [],
      hobbies: data.hobbies || [],
    };

    console.log(`[API] submitCV called with resumeId: "${resumeId}"`);

    if (!resumeId || resumeId.trim() === '') {
      // Create new resume
      console.log('[API] No resumeId provided, creating new resume via POST');
      const response = (await http.post(ENDPOINTS.CREATE_RESUME, { ...toBackendPayload(cleanData), isDraft: false })) as { id: string };
      console.log(`[API] New resume created with ID: ${response.id}`);
      return { cvId: response.id };
    } else {
      // Try to update existing resume
      console.log(`[API] Attempting to update resume ${resumeId} via PATCH`);
      try {
        await http.patch(ENDPOINTS.UPDATE_RESUME(resumeId), { ...toBackendPayload(cleanData), isDraft: false });
        console.log(`[API] Resume ${resumeId} updated successfully`);
        return { cvId: resumeId };
      } catch (error) {
        // If 404, the resume doesn't exist on backend - ask user if they want to convert
        if (error instanceof HttpError && error.status === 404) {
          console.warn(`[API] Resume ${resumeId} not found on backend (404). Asking user to convert to new resume.`);
          throw new ResumeNotFoundError(resumeId);
        }
        console.error(`[API] PATCH failed with status ${(error as HttpError).status}:`, error);
        throw error;
      }
    }
  } catch (error) {
    if (error instanceof HttpError) {
      const message = (error.data as { message?: string })?.message || `Failed to submit CV. Please try again. (HTTP ${error.status})`;
      console.error('[API] submitCV failed:', message);
      throw new Error(message);
    }
    console.error('[API] submitCV unexpected error:', error);
    throw error;
  }
}

// ─── Resume Management ───────────────────────────────────────────────────────

export async function getUserResumes(): Promise<SavedCV[]> {
  try {
    const response = (await http.get(ENDPOINTS.GET_USER_RESUMES)) as Partial<SavedCV>[];
    return (Array.isArray(response) ? response : []).map((cv) => normalizeSavedCV(cv));
  } catch (error) {
    if (error instanceof HttpError) {
      throw new Error('Failed to load CVs.');
    }
    throw error;
  }
}

export async function uploadResume(file: File, signal?: AbortSignal): Promise<SavedCV> {
  const formData = new FormData();
  formData.append('file', file);

  try {
    const response = await http.post(ENDPOINTS.UPLOAD_RESUME, formData, { signal });
    return normalizeUploadedResume(response, file.name);
  } catch (error) {
    if (error instanceof HttpError) {
      const message = (error.data as { message?: string } | null)?.message;
      throw new Error(message || 'We could not upload this CV. Please check the file and try again.');
    }
    throw error;
  }
}

export async function getResumeById(id: string): Promise<SavedCV> {
  try {
    const response = (await http.get(ENDPOINTS.GET_RESUME(id))) as Partial<SavedCV>;
    return normalizeSavedCV(response);
  } catch (error) {
    if (error instanceof HttpError) {
      throw new Error('Failed to load CV.');
    }
    throw error;
  }
}

export async function deleteResume(id: string): Promise<void> {
  try {
    await http.delete(ENDPOINTS.DELETE_RESUME(id));
  } catch (error) {
    if (error instanceof HttpError) {
      throw new Error('Failed to delete CV.');
    }
    throw error;
  }
}

// ─── AI Features ─────────────────────────────────────────────────────────────

export interface AISuggestionsRequest {
  fieldName: 'workExperience' | 'skills' | 'professionalSummary' | 'certifications';
  currentContent: string;
  jobDescription: string;
  conversationId?: string;
}

export interface AISuggestionsResponse {
  conversationId: string;
  items: string[];
  fieldName: string;
  reasoning: string;
}

export async function requestAISuggestions(
  request: AISuggestionsRequest
): Promise<AISuggestionsResponse> {
  try {
    const response = (await http.post(
      ENDPOINTS.AI_SUGGESTIONS,
      request
    )) as AISuggestionsResponse;
    return response;
  } catch (error) {
    if (error instanceof HttpError) {
      throw new Error('Failed to get AI suggestions. Please try again.');
    }
    throw error;
  }
}

export async function getAIBulletPoints(
  jobDescription: string,
  workExperience: WorkExperience[],
  conversationId?: string
): Promise<{ items: string[]; conversationId: string; reasoning: string }> {
  return requestAISuggestions({
    fieldName: 'workExperience',
    currentContent: serializeWorkExperienceForAI(workExperience),
    jobDescription,
    conversationId,
  });
}

export async function getAISkillSuggestions(
  jobDescription: string,
  currentSkills: string[],
  conversationId?: string
): Promise<{ items: string[]; conversationId: string; reasoning: string }> {
  return requestAISuggestions({
    fieldName: 'skills',
    currentContent: JSON.stringify(currentSkills),
    jobDescription,
    conversationId,
  });
}

export async function generateSummary(
  jobDescription: string,
  currentSummary: string = '',
  conversationId?: string
): Promise<{ items: string[]; conversationId: string; reasoning: string }> {
  return requestAISuggestions({
    fieldName: 'professionalSummary',
    currentContent: currentSummary,
    jobDescription,
    conversationId,
  });
}

export async function suggestCertifications(
  jobDescription: string,
  currentCertifications: string[] = [],
  conversationId?: string
): Promise<{ items: string[]; conversationId: string; reasoning: string }> {
  // Format certifications as JSON array string
  const currentContent = currentCertifications.length > 0
    ? JSON.stringify(currentCertifications)
    : JSON.stringify(['Professional Certification']);

  return requestAISuggestions({
    fieldName: 'certifications',
    currentContent,
    jobDescription,
    conversationId,
  });
}

// ─── User Profile ────────────────────────────────────────────────────────────

export async function getUserProfile(): Promise<User> {
  try {
    const response = (await http.get(ENDPOINTS.GET_PROFILE)) as User;
    return response;
  } catch (error) {
    if (error instanceof HttpError) {
      throw new Error('Failed to load profile.');
    }
    throw error;
  }
}

export async function updateProfile(data: { fullName: string; email: string }): Promise<void> {
  try {
    await http.put(ENDPOINTS.GET_PROFILE, data);
  } catch (error) {
    if (error instanceof HttpError) {
      throw new Error('Failed to update profile.');
    }
    throw error;
  }
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  try {
    await http.put(ENDPOINTS.CHANGE_PASSWORD, { currentPassword, newPassword });
  } catch (error) {
    if (error instanceof HttpError) {
      throw new Error(
        getApiErrorMessage(
          error,
          'Unable to change your password. Please verify your current password and try again.'
        )
      );
    }
    throw error;
  }
}

export async function deleteAccount(): Promise<void> {
  try {
    await http.delete(ENDPOINTS.DELETE_ACCOUNT);
  } catch (error) {
    if (error instanceof HttpError) {
      throw new Error('Failed to delete account.');
    }
    throw error;
  }
}

// ─── Products ────────────────────────────────────────────────────────────────

export interface Product {
  id: string;
  name: string;
  description: string;
  price: number;
  currency: string;
  credits: number;
  features?: string[];
  active: boolean;
}

interface ProductApiResponse extends Partial<Product> {
  _id?: string;
  productId?: string;
  pricing?: Array<{ amount?: number; currency?: string }>;
}

export async function getActiveProducts(): Promise<Product[]> {
  try {
    const response = (await http.get('/product/active')) as ProductApiResponse[];

    // Normalize product objects to ensure all required fields exist
    return response.map((product) => {
      // Extract price from pricing array if available
      const pricing = product.pricing?.[0];
      const price = pricing?.amount || product.price || 0;
      const currency = pricing?.currency || product.currency || 'GBP';

      return {
        ...product,
        id: product.id || product._id || product.productId || '',
        price: price,
        currency: currency,
      } as Product;
    });
  } catch (error) {
    if (error instanceof HttpError) {
      throw new Error('Failed to load products.');
    }
    throw error;
  }
}

export async function getProductById(productId: string): Promise<Product> {
  try {
    const response = (await http.get(`/product/find/${productId}`)) as Product;
    return response;
  } catch (error) {
    if (error instanceof HttpError) {
      throw new Error('Failed to load product.');
    }
    throw error;
  }
}

// ─── Credits ─────────────────────────────────────────────────────────────────

export interface CreditFieldUsage {
  fieldName: string;
  creditsAllocated: number;
  creditsRemaining: number;
  creditsUsed: number;
  creditCostPerUse: number;
  usagePercentage: number;
}

export interface CreditBalance {
  userId: string;
  overallUsagePercentage: number;
  totalCreditsAllocated: number;
  totalCreditsRemaining: number;
  totalCreditsUsed: number;
  fields: CreditFieldUsage[];
}

export async function getUserCreditBalance(userId: string): Promise<CreditBalance> {
  try {
    const response = (await http.get(
      `/internal/ai-credits/user-balance/${userId}/usage`
    )) as CreditBalance;
    return response;
  } catch (error) {
    // No credit record yet means nothing has been purchased, not a failed lookup.
    if (error instanceof HttpError && error.status === 404) {
      return emptyCreditBalance(userId);
    }
    if (error instanceof HttpError) {
      throw new Error('Failed to load credit balance.');
    }
    throw error;
  }
}

// ─── Payments ────────────────────────────────────────────────────────────────

export interface PaymentResponse {
  transactionId: string;
  status?: string;
  paymentStatus?: string;
  amount?: number;
  currency?: string;
  paymentLink?: string;
  referenceId?: string;
}

export async function initiatePayment(
  userId: string,
  productId: string,
  quantity: number = 1
): Promise<PaymentResponse> {
  try {
    const response = (await http.post(ENDPOINTS.INITIATE_PAYMENT, {
      customer: { id: userId },
      product: { productId, quantity },
    })) as PaymentResponse;
    return response;
  } catch (error) {
    if (error instanceof HttpError) {
      throw new Error('Failed to initiate payment.');
    }
    throw error;
  }
}

export async function verifyPayment(transactionId: string): Promise<PaymentResponse> {
  try {
    const response = (await http.get(
      ENDPOINTS.VERIFY_PAYMENT(transactionId)
    )) as PaymentResponse;
    return response;
  } catch (error) {
    if (error instanceof HttpError) {
      throw new Error('Failed to verify payment.');
    }
    throw error;
  }
}

export async function getPaymentHistory(userId: string): Promise<PaymentResponse[]> {
  try {
    const response = (await http.get(
      `${ENDPOINTS.GET_PAYMENT_HISTORY}?userId=${userId}`
    )) as PaymentResponse[];
    return response;
  } catch (error) {
    if (error instanceof HttpError) {
      throw new Error('Failed to load payment history.');
    }
    throw error;
  }
}
