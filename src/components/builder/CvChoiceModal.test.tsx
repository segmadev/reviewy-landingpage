import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import CvChoiceModal from './CvChoiceModal';

const h = vi.hoisted(() => ({
  navigate: vi.fn(),
  startNew: vi.fn(),
  auth: { isAuthenticated: false },
  dispatch: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  upload: vi.fn(),
}));

vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => h.navigate,
}));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => h.auth }));
vi.mock('../../context/BuilderContext', () => ({ useBuilder: () => ({ dispatch: h.dispatch }) }));
vi.mock('../../context/ToastContext', () => ({ useToast: () => ({ success: h.success, error: h.error }) }));
vi.mock('../../hooks/useStartNewCV', () => ({ useStartNewCV: () => h.startNew }));
vi.mock('../../services/api', () => ({ uploadResume: (...args: unknown[]) => h.upload(...args) }));
vi.mock('../../services/cvLibrary', () => ({ setActiveCV: vi.fn() }));

const renderModal = (onClose = vi.fn()) => {
  render(
    <MemoryRouter>
      <CvChoiceModal isOpen onClose={onClose} />
    </MemoryRouter>,
  );
  return onClose;
};

const pdf = () => new File(['cv'], 'my-cv.pdf', { type: 'application/pdf' });

describe('CvChoiceModal', () => {
  afterEach(() => cleanup());

  beforeEach(() => {
    h.navigate.mockReset();
    h.startNew.mockReset();
    h.dispatch.mockReset();
    h.success.mockReset();
    h.error.mockReset();
    h.upload.mockReset();
    h.auth.isAuthenticated = false;
  });

  it('renders nothing while closed', () => {
    render(
      <MemoryRouter>
        <CvChoiceModal isOpen={false} onClose={vi.fn()} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('offers a new CV or an upload', () => {
    renderModal();
    expect(screen.getByRole('button', { name: /start a new cv/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /upload my cv/i })).toBeTruthy();
  });

  it('starts a blank CV and closes when "Start a new CV" is chosen', () => {
    const onClose = renderModal();
    fireEvent.click(screen.getByRole('button', { name: /start a new cv/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(h.startNew).toHaveBeenCalledTimes(1);
  });

  it('asks signed-out visitors to sign in before uploading', () => {
    const onClose = renderModal();
    fireEvent.click(screen.getByRole('button', { name: /upload my cv/i }));
    fireEvent.click(screen.getByRole('button', { name: /sign in to upload/i }));
    expect(onClose).toHaveBeenCalled();
    expect(h.navigate).toHaveBeenCalledWith('/auth/login');
    expect(h.upload).not.toHaveBeenCalled();
  });

  it('uploads the CV and opens the builder with the extracted details', async () => {
    h.auth.isAuthenticated = true;
    h.upload.mockResolvedValue({ id: 'resume-9', name: 'My CV' });
    const onClose = renderModal();

    fireEvent.click(screen.getByRole('button', { name: /upload my cv/i }));
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [pdf()] } });
    fireEvent.click(screen.getByRole('button', { name: /upload & autofill cv/i }));

    await waitFor(() => expect(h.navigate).toHaveBeenCalledWith('/builder/resume-9'));
    expect(h.upload).toHaveBeenCalledTimes(1);
    expect(h.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'LOAD_CV' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('shows the server message when the upload fails and stays on the page', async () => {
    h.auth.isAuthenticated = true;
    h.upload.mockRejectedValue(new Error('This file could not be read.'));
    renderModal();

    fireEvent.click(screen.getByRole('button', { name: /upload my cv/i }));
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [pdf()] } });
    fireEvent.click(screen.getByRole('button', { name: /upload & autofill cv/i }));

    expect(await screen.findByText('This file could not be read.')).toBeTruthy();
    expect(h.navigate).not.toHaveBeenCalled();
    expect(h.error).toHaveBeenCalledWith('This file could not be read.');
  });
});
