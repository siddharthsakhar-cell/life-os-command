import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { isVerifiedStudioOwner, STUDIO_OWNER_EMAIL, studioAuth, studioDb } from './firebase';

const WORKSPACE_DOC_ID = 'siddharth_owner';

export async function syncWorkspaceToCloud(): Promise<boolean> {
  const u = studioAuth.currentUser;
  if (!isVerifiedStudioOwner(u)) return false;

  try {
    const res = await fetch('/api/integrations/export', { credentials: 'include' });
    if (!res.ok) return false;
    const snapshot = (await res.json()) as Record<string, unknown>;

    await setDoc(
      doc(studioDb, 'lifeos_workspaces', WORKSPACE_DOC_ID),
      {
        ownerEmail: STUDIO_OWNER_EMAIL,
        tasks: snapshot.tasks || [],
        notes: snapshot.notes || [],
        memories: snapshot.memories || [],
        geminiPlans: snapshot.geminiPlans || [],
        videoSaves: snapshot.videoSaves || [],
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    return true;
  } catch {
    return false;
  }
}

export async function restoreWorkspaceFromCloud(): Promise<number> {
  const u = studioAuth.currentUser;
  if (!isVerifiedStudioOwner(u)) return 0;

  try {
    const snap = await getDoc(doc(studioDb, 'lifeos_workspaces', WORKSPACE_DOC_ID));
    if (!snap.exists()) return 0;
    const data = snap.data() as Record<string, unknown>;

    const res = await fetch('/api/integrations/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        tasks: data.tasks || [],
        notes: data.notes || [],
        memories: data.memories || [],
        geminiPlans: data.geminiPlans || [],
        videoSaves: data.videoSaves || [],
      }),
    });
    if (!res.ok) return 0;
    const json = (await res.json()) as { imported?: number };
    return json.imported || 0;
  } catch {
    return 0;
  }
}
