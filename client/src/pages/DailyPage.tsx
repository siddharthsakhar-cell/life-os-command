import React, { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { isVerifiedStudioOwner, STUDIO_OWNER_EMAIL, studioAuth } from '../lib/firebase';

const GIMICO_ORIGIN = 'https://gimico-130099917990.asia-southeast1.run.app';
const GIMICO_DAILY_EMBED_URL = `${GIMICO_ORIGIN}/?embed=daily`;

export const DailyPage: React.FC = () => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [fbUser, setFbUser] = useState<User | null>(studioAuth.currentUser);

  useEffect(() => {
    return onAuthStateChanged(studioAuth, (u) => setFbUser(u));
  }, []);

  const postSyncToGimico = () => {
    if (!isVerifiedStudioOwner(fbUser)) return;
    try {
      iframeRef.current?.contentWindow?.postMessage(
        {
          type: 'LIFEOS_SYNC_ACCOUNT',
          email: fbUser?.email || STUDIO_OWNER_EMAIL,
        },
        GIMICO_ORIGIN
      );
    } catch {
      // ignore cross-origin postMessage errors before iframe loads
    }
  };

  useEffect(() => {
    if (isVerifiedStudioOwner(fbUser)) {
      const t = window.setTimeout(postSyncToGimico, 800);
      return () => window.clearTimeout(t);
    }
  }, [fbUser]);

  return (
    <div className="flex h-[calc(100vh-8rem)] min-h-[600px] flex-col lg:h-[calc(100vh-5rem)]">
      <iframe
        ref={iframeRef}
        src={GIMICO_DAILY_EMBED_URL}
        title="Gimico Daily Tab"
        onLoad={postSyncToGimico}
        allow="microphone; camera; clipboard-write"
        className="w-full flex-1 rounded-2xl border bg-[#131314]"
        style={{ borderColor: 'var(--border-hairline)' }}
      />
    </div>
  );
};
