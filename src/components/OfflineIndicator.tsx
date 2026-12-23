import { memo, useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';

export const OfflineIndicator = memo(function OfflineIndicator() {
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return (
    <AnimatePresence>
      {isOffline && (
        <motion.div
          initial={{ opacity: 0, y: -16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -16 }}
          role="status"
          aria-live="polite"
          data-testid="offline-indicator"
          className="fixed top-3 left-1/2 z-50 -translate-x-1/2 inline-flex items-center gap-2 rounded-xl border border-amber-400/40 bg-[#17120A]/95 px-3.5 py-2 text-xs font-medium text-amber-200 shadow-xl"
        >
          <WifiOff className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
          <span>Offline — local pixel &amp; metadata tools still work</span>
        </motion.div>
      )}
    </AnimatePresence>
  );
});
