import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, FilePlus, FileText, LoaderCircle, UploadCloud, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useBuilder } from '../../context/BuilderContext';
import { useToast } from '../../context/ToastContext';
import { useStartNewCV } from '../../hooks/useStartNewCV';
import { uploadResume } from '../../services/api';
import { setActiveCV } from '../../services/cvLibrary';
import { RESUME_FILE_ACCEPT, validateResumeFile } from '../../services/resumeUpload';

interface CvChoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type Mode = 'choose' | 'upload';

/**
 * Shown from the landing page before the builder opens: start a blank CV, or upload an existing one
 * and let the builder autofill it.
 */
export default function CvChoiceModal({ isOpen, onClose }: CvChoiceModalProps) {
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const { dispatch } = useBuilder();
  const { success, error: showError } = useToast();
  const startNewCV = useStartNewCV();

  const [mode, setMode] = useState<Mode>('choose');
  const [file, setFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Each opening starts on the two-option choice, with nothing left over from the last visit.
  useEffect(() => {
    if (!isOpen) {
      setMode('choose');
      setFile(null);
      setValidationError(null);
    }
  }, [isOpen]);

  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isUploading) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, isUploading, onClose]);

  if (!isOpen) return null;

  const handleStartNew = () => {
    onClose();
    startNewCV();
  };

  const selectFile = (nextFile?: File) => {
    if (!nextFile) return;
    const error = validateResumeFile(nextFile);
    setValidationError(error);
    setFile(error ? null : nextFile);
  };

  const handleInput = (event: ChangeEvent<HTMLInputElement>) => {
    selectFile(event.target.files?.[0]);
    event.target.value = '';
  };

  const handleUpload = async () => {
    if (!file || isUploading) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setIsUploading(true);
    setValidationError(null);

    try {
      const resume = await uploadResume(file, controller.signal);
      dispatch({ type: 'LOAD_CV', payload: resume });
      setActiveCV(resume.id);
      success('Resume uploaded and details extracted. Review your information before finishing.');
      onClose();
      navigate(`/builder/${resume.id}`);
    } catch (error) {
      if (controller.signal.aborted) return;
      const message = error instanceof Error ? error.message : 'Resume upload failed. Please try again.';
      setValidationError(message);
      showError(message);
    } finally {
      if (!controller.signal.aborted) setIsUploading(false);
    }
  };

  const handleSignIn = () => {
    onClose();
    navigate('/auth/login');
  };

  const closeIfIdle = () => {
    if (!isUploading) onClose();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeIfIdle();
      }}
    >
      <div role="dialog" aria-modal="true" aria-labelledby="cv-choice-title" className="relative w-full max-w-2xl rounded-2xl bg-white p-6 shadow-2xl sm:p-8">
        <button
          type="button"
          onClick={closeIfIdle}
          disabled={isUploading}
          aria-label="Close"
          className="absolute right-4 top-4 rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-40"
        >
          <X className="h-5 w-5" />
        </button>

        {mode === 'choose' ? (
          <>
            <h2 id="cv-choice-title" className="pr-8 text-xl font-bold text-gray-900 sm:text-2xl">How would you like to start?</h2>
            <p className="mt-2 text-sm text-gray-600">Begin with a blank CV, or bring your current one and we will fill in the details for you.</p>

            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              <button
                type="button"
                onClick={handleStartNew}
                className="group flex flex-col items-start rounded-xl border-2 border-gray-200 p-5 text-left transition hover:border-[#68AE24] hover:bg-[#F7FBF4]"
              >
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#E8F4DE] text-[#58A51F]">
                  <FilePlus className="h-5 w-5" />
                </span>
                <span className="mt-4 text-base font-bold text-gray-900">Start a new CV</span>
                <span className="mt-1 text-sm leading-6 text-gray-600">Build from scratch, step by step, with AI suggestions along the way.</span>
              </button>

              <button
                type="button"
                onClick={() => setMode('upload')}
                className="group flex flex-col items-start rounded-xl border-2 border-gray-200 p-5 text-left transition hover:border-[#68AE24] hover:bg-[#F7FBF4]"
              >
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#E8F4DE] text-[#58A51F]">
                  <UploadCloud className="h-5 w-5" />
                </span>
                <span className="mt-4 text-base font-bold text-gray-900">Upload my CV</span>
                <span className="mt-1 text-sm leading-6 text-gray-600">Upload a PDF or Word file and review the details we extract.</span>
              </button>
            </div>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => { setMode('choose'); setFile(null); setValidationError(null); }}
              disabled={isUploading}
              className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-gray-500 hover:text-gray-800 disabled:opacity-40"
            >
              <ArrowLeft className="h-4 w-4" /> Back
            </button>
            <h2 id="cv-choice-title" className="pr-8 text-xl font-bold text-gray-900 sm:text-2xl">Upload your CV</h2>

            {!isAuthenticated ? (
              <div className="mt-6 rounded-xl border border-[#DDE8D5] bg-[#F8FBF6] p-5">
                <p className="text-sm text-gray-700">Sign in to upload your CV. Your details are saved to your account so you can come back to them.</p>
                <button
                  type="button"
                  onClick={handleSignIn}
                  className="mt-4 w-full rounded-xl bg-[#68AE24] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#599D1B]"
                >
                  Sign in to upload
                </button>
              </div>
            ) : (
              <>
                <p className="mt-2 text-sm text-gray-600">We will extract your contact details, experience, education and skills, then place them into the builder for you to review.</p>

                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => !isUploading && inputRef.current?.click()}
                  onKeyDown={(event) => {
                    if ((event.key === 'Enter' || event.key === ' ') && !isUploading) inputRef.current?.click();
                  }}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    event.preventDefault();
                    if (!isUploading) selectFile(event.dataTransfer.files?.[0]);
                  }}
                  className="mt-5 flex min-h-40 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#CBD8C2] bg-[#FBFCFA] px-5 py-6 text-center transition-colors hover:border-[#68AE24] hover:bg-[#F7FBF4]"
                >
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#E8F4DE] text-[#58A51F]">
                    <UploadCloud className="h-6 w-6" />
                  </span>
                  <p className="mt-3 text-sm font-bold text-gray-900">Drop your CV here or click to browse</p>
                  <p className="mt-1 text-xs text-gray-500">PDF or DOCX</p>
                  <input ref={inputRef} type="file" accept={RESUME_FILE_ACCEPT} onChange={handleInput} className="sr-only" />
                </div>

                {file && (
                  <div className="mt-3 flex items-center gap-3 rounded-xl border border-[#DDE8D5] bg-[#F8FBF6] p-3">
                    <FileText className="h-5 w-5 shrink-0 text-[#58A51F]" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-gray-800">{file.name}</p>
                      <p className="text-xs text-gray-500">{(file.size / 1024 / 1024).toFixed(2)} MB</p>
                    </div>
                    {!isUploading && (
                      <button type="button" onClick={() => setFile(null)} aria-label="Remove selected CV" className="rounded-lg p-1.5 text-gray-400 hover:bg-white hover:text-red-500">
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                )}

                {validationError && <p role="alert" className="mt-3 text-sm font-medium text-red-600">{validationError}</p>}

                <button
                  type="button"
                  onClick={handleUpload}
                  disabled={!file || isUploading}
                  className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-[#68AE24] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#599D1B] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isUploading ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
                  {isUploading ? 'Uploading and extracting…' : 'Upload & Autofill CV'}
                </button>
              </>
            )}
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
