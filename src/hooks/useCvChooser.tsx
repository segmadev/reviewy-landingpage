import { useCallback, useState } from 'react';
import CvChoiceModal from '../components/builder/CvChoiceModal';

/**
 * Landing-page entry to the builder. `openChooser` shows the start-new or upload choice;
 * render `chooser` once in the component that owns the button.
 */
export function useCvChooser() {
  const [isOpen, setIsOpen] = useState(false);
  const openChooser = useCallback(() => setIsOpen(true), []);
  const closeChooser = useCallback(() => setIsOpen(false), []);
  const chooser = <CvChoiceModal isOpen={isOpen} onClose={closeChooser} />;
  return { openChooser, chooser };
}
