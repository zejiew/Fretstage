import {
  DEFAULT_STAGE_CONFIG,
  type AuthStatusResponse,
  type DifficultyLevel,
  type ScoreFormat,
  type ScoreMetadata,
  type ScoreTrackSummary,
  type StageConfig,
} from '../types/guitar';

const API_BASE = '/api';

export interface UploadScorePayload {
  file: File;
  title: string;
  artist: string;
  album?: string;
  format: ScoreFormat;
  bpm: number;
  barCount: number;
  trackCount: number;
  tracks: ScoreTrackSummary[];
  defaultTrackIndex: number;
  tuningName: string;
  difficulty: DifficultyLevel;
  tags: string[];
  description?: string;
  featured?: boolean;
}

export interface UpdateScorePayload {
  title?: string;
  artist?: string;
  album?: string;
  difficulty?: DifficultyLevel;
  tags?: string[];
  description?: string;
  defaultTrackIndex?: number;
  featured?: boolean;
}

function buildAdminHeaders(adminToken: string): HeadersInit {
  const headers: Record<string, string> = {};
  if (adminToken.trim()) {
    headers['X-Admin-Token'] = adminToken.trim();
  }
  return headers;
}

export async function fetchCloudScores(): Promise<ScoreMetadata[]> {
  const res = await fetch(`${API_BASE}/scores`, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`无法加载曲谱列表 (${res.status})`);
  }
  const data = (await res.json()) as { scores: ScoreMetadata[] };
  return data.scores ?? [];
}

export async function fetchScoreBytes(id: string): Promise<Uint8Array> {
  const res = await fetch(`${API_BASE}/scores/${encodeURIComponent(id)}/file`, {
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`无法下载曲谱文件 (${res.status})`);
  }
  const buf = await res.arrayBuffer();
  return new Uint8Array(buf);
}

export async function fetchStageConfig(): Promise<StageConfig> {
  try {
    const res = await fetch(`${API_BASE}/stage-config`, { cache: 'no-store' });
    if (!res.ok) return DEFAULT_STAGE_CONFIG;
    const data = (await res.json()) as { config?: Partial<StageConfig> };
    return {
      ...DEFAULT_STAGE_CONFIG,
      ...data.config,
      paramMapping: {
        ...DEFAULT_STAGE_CONFIG.paramMapping,
        ...(data.config?.paramMapping ?? {}),
      },
    };
  } catch {
    return DEFAULT_STAGE_CONFIG;
  }
}

export async function verifyAdminToken(adminToken: string): Promise<AuthStatusResponse> {
  const res = await fetch(`${API_BASE}/admin/verify`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...buildAdminHeaders(adminToken),
    },
    body: JSON.stringify({}),
  });
  if (!res.ok) {
    return { requiresPassword: true, authenticated: false, devMode: false };
  }
  return (await res.json()) as AuthStatusResponse;
}

export async function uploadScore(
  payload: UploadScorePayload,
  adminToken: string,
): Promise<ScoreMetadata> {
  const form = new FormData();
  form.append('file', payload.file);
  form.append(
    'meta',
    JSON.stringify({
      title: payload.title,
      artist: payload.artist,
      album: payload.album,
      format: payload.format,
      bpm: payload.bpm,
      barCount: payload.barCount,
      trackCount: payload.trackCount,
      tracks: payload.tracks,
      defaultTrackIndex: payload.defaultTrackIndex,
      tuningName: payload.tuningName,
      difficulty: payload.difficulty,
      tags: payload.tags,
      description: payload.description,
      featured: payload.featured ?? false,
    }),
  );

  const res = await fetch(`${API_BASE}/admin/scores`, {
    method: 'POST',
    headers: buildAdminHeaders(adminToken),
    body: form,
  });

  if (!res.ok) {
    const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(errBody?.error || `上传失败 (${res.status})`);
  }

  const data = (await res.json()) as { score: ScoreMetadata };
  return data.score;
}

export async function updateScore(
  id: string,
  patch: UpdateScorePayload,
  adminToken: string,
): Promise<ScoreMetadata> {
  const res = await fetch(`${API_BASE}/admin/scores/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...buildAdminHeaders(adminToken),
    },
    body: JSON.stringify(patch),
  });

  if (!res.ok) {
    const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(errBody?.error || `更新曲谱失败 (${res.status})`);
  }

  const data = (await res.json()) as { score: ScoreMetadata };
  return data.score;
}

export async function deleteScore(id: string, adminToken: string): Promise<void> {
  const res = await fetch(`${API_BASE}/admin/scores/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: buildAdminHeaders(adminToken),
  });

  if (!res.ok) {
    const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(errBody?.error || `删除曲谱失败 (${res.status})`);
  }
}

export async function saveStageConfig(
  config: StageConfig,
  adminToken: string,
): Promise<StageConfig> {
  const res = await fetch(`${API_BASE}/admin/stage-config`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...buildAdminHeaders(adminToken),
    },
    body: JSON.stringify(config),
  });

  if (!res.ok) {
    const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(errBody?.error || `保存舞台配置失败 (${res.status})`);
  }

  const data = (await res.json()) as { config: StageConfig };
  return data.config;
}

export async function uploadFavicon(
  file: File,
  adminToken: string,
): Promise<{ iconUrl: string; config: StageConfig }> {
  const form = new FormData();
  form.append('icon', file);

  const res = await fetch(`${API_BASE}/admin/favicon`, {
    method: 'POST',
    headers: buildAdminHeaders(adminToken),
    body: form,
  });

  if (!res.ok) {
    const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(errBody?.error || `上传图标失败 (${res.status})`);
  }

  return (await res.json()) as { iconUrl: string; config: StageConfig };
}

export async function resetFavicon(adminToken: string): Promise<StageConfig> {
  const res = await fetch(`${API_BASE}/admin/favicon`, {
    method: 'DELETE',
    headers: buildAdminHeaders(adminToken),
  });

  if (!res.ok) {
    const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(errBody?.error || `恢复默认图标失败 (${res.status})`);
  }

  const data = (await res.json()) as { config: StageConfig };
  return data.config;
}
