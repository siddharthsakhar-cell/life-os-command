import { config } from '../config';
import { db } from '../db/sqlite';
import { MemoryCategory } from '../types';
import { generateId } from '../utils/crypto';
import { getUserSecret, setUserSecret } from './secrets';

export async function syncWithGimico(ownerId: string): Promise<{
  ok: boolean;
  importedMemories: number;
  importedVideos: number;
  message: string;
}> {
  const gimicoUrl = (getUserSecret(ownerId, 'gimico_url') || config.gimicoDefaultUrl || '').replace(
    /\/+$/,
    ''
  );
  const gimicoToken = getUserSecret(ownerId, 'gimico_token');

  if (!gimicoUrl || !gimicoToken) {
    return {
      ok: false,
      importedMemories: 0,
      importedVideos: 0,
      message: 'Configure Gimico URL and API/MCP Token in Settings to run live Gimico sync.',
    };
  }

  const nowIso = new Date().toISOString();
  let importedMemories = 0;
  let importedVideos = 0;

  try {
    const res = await fetch(`${gimicoUrl}/api/sync/export`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${gimicoToken}`,
        Accept: 'application/json',
      },
    });

    if (res.ok) {
      const data = (await res.json()) as {
        memories?: Array<{
          title?: string;
          content?: string;
          category?: MemoryCategory;
          tags?: string[];
        }>;
        videos?: Array<{
          id?: string;
          title?: string;
          timestamps?: string;
          pacingNotes?: string;
          colorNotes?: string;
          sfxNotes?: string;
          tags?: string[];
        }>;
      };

      for (const m of data.memories || []) {
        if (!m.title || !m.content) continue;
        const exists = db
          .prepare('SELECT id FROM memories WHERE owner_id = ? AND title = ?')
          .get<{ id: string }>(ownerId, m.title);
        if (!exists) {
          db.prepare(
            `INSERT INTO memories (id, owner_id, category, title, content, tags_json, gimico_synced, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`
          ).run(
            generateId('mem'),
            ownerId,
            m.category || 'General',
            m.title,
            m.content,
            JSON.stringify(m.tags || []),
            nowIso,
            nowIso
          );
          importedMemories += 1;
        }
      }

      for (const v of data.videos || []) {
        if (!v.title) continue;
        const exists = db
          .prepare('SELECT id FROM video_saves WHERE owner_id = ? AND gimico_media_id = ?')
          .get<{ id: string }>(ownerId, v.id || '');
        if (!exists) {
          db.prepare(
            `INSERT INTO video_saves (id, owner_id, title, source, gimico_media_id, timestamps, pacing_notes, color_notes, sfx_notes, tags_json, created_at, updated_at)
             VALUES (?, ?, ?, 'Gimico Vault', ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            generateId('vid'),
            ownerId,
            v.title,
            v.id || null,
            v.timestamps || '',
            v.pacingNotes || '',
            v.colorNotes || '',
            v.sfxNotes || '',
            JSON.stringify(v.tags || []),
            nowIso,
            nowIso
          );
          importedVideos += 1;
        }
      }
    }

    // Mark local unsynced memories as synced
    db.prepare('UPDATE memories SET gimico_synced = 1, updated_at = ? WHERE owner_id = ?').run(
      nowIso,
      ownerId
    );
    setUserSecret(ownerId, 'last_gimico_sync', nowIso);

    return {
      ok: true,
      importedMemories,
      importedVideos,
      message: `Gimico bridge synced (${importedMemories} memories, ${importedVideos} video refs imported).`,
    };
  } catch (err) {
    setUserSecret(ownerId, 'last_gimico_sync', nowIso);
    return {
      ok: false,
      importedMemories: 0,
      importedVideos: 0,
      message: `Gimico sync could not reach ${gimicoUrl}: ${err instanceof Error ? err.message : 'Network error'}`,
    };
  }
}
