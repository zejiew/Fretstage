import { Hono } from 'hono';
import type {
  DifficultyLevel,
  ScoreFormat,
  ScoreMetadata,
  ScoreTrackSummary,
  StageConfig,
} from '../src/types/guitar';
import { DEFAULT_PARAM_MAPPING, DEFAULT_STAGE_CONFIG } from '../src/types/guitar';

const ALLOWED_FORMATS = new Set<ScoreFormat>([
  'gp',
  'gp3',
  'gp4',
  'gp5',
  'gpx',
  'gtp',
  'atex',
]);

const ALLOWED_DIFFICULTIES = new Set<DifficultyLevel>([
  'beginner',
  'intermediate',
  'advanced',
  'virtuoso',
]);

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB (safely within Workers KV 25 MB value limit)
const MAX_FAVICON_BYTES = 1 * 1024 * 1024; // 1 MB max for custom ICO / PNG / SVG / WebP
const META_PREFIX = 'score:meta:';
const FILE_PREFIX = 'score:file:';
const STAGE_CONFIG_KEY = 'config:stage';
const FAVICON_ASSET_KEY = 'asset:favicon';

const DEFAULT_FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f59e0b"/><stop offset="1" stop-color="#38bdf8"/></linearGradient></defs><path d="M32 6 C50 6 58 20 52 38 C46 54 36 58 32 58 C28 58 18 54 12 38 C6 20 14 6 32 6 Z" fill="url(#g)"/></svg>`;

const ALLOWED_ICON_MIMES: Record<string, string> = {
  ico: 'image/x-icon',
  png: 'image/png',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
};

const app = new Hono<{ Bindings: Env }>();

function logInfo(message: string, extra: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ level: 'info', message, ...extra }));
}

function logError(message: string, error: unknown, extra: Record<string, unknown> = {}) {
  console.error(
    JSON.stringify({
      level: 'error',
      message,
      error: error instanceof Error ? error.message : String(error),
      ...extra,
    }),
  );
}

/**
 * Constant-time token verification using SHA-256 digests + crypto.subtle.timingSafeEqual.
 */
async function timingSafeVerify(provided: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(provided)),
    crypto.subtle.digest('SHA-256', encoder.encode(expected)),
  ]);
  return crypto.subtle.timingSafeEqual(providedHash, expectedHash);
}

function isLocalhostRequest(request: Request): boolean {
  try {
    const hostname = new URL(request.url).hostname;
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
  } catch {
    return false;
  }
}

async function checkAdminAuth(
  request: Request,
  env: Env,
): Promise<{
  ok: boolean;
  requiresPassword: boolean;
  devMode: boolean;
  status: number;
  error?: string;
}> {
  const configuredSecret = (env.ADMIN_PASSWORD ?? '').trim();
  const providedToken = (request.headers.get('X-Admin-Token') ?? '').trim();

  if (configuredSecret.length > 0) {
    if (!providedToken) {
      return {
        ok: false,
        requiresPassword: true,
        devMode: false,
        status: 401,
        error: '请输入后台管理密码',
      };
    }
    const valid = await timingSafeVerify(providedToken, configuredSecret);
    if (!valid) {
      return {
        ok: false,
        requiresPassword: true,
        devMode: false,
        status: 401,
        error: '后台密码不正确',
      };
    }
    return { ok: true, requiresPassword: true, devMode: false, status: 200 };
  }

  // No ADMIN_PASSWORD configured: allow seamless local dev on localhost, block open prod writes
  if (isLocalhostRequest(request)) {
    return { ok: true, requiresPassword: false, devMode: true, status: 200 };
  }

  return {
    ok: false,
    requiresPassword: true,
    devMode: false,
    status: 503,
    error:
      '生产环境尚未设置 ADMIN_PASSWORD Secret。请运行 cf workers secrets update ADMIN_PASSWORD 设置后台密码后再上传。',
  };
}

function inferFormatFromFilename(filename: string, fallback?: string): ScoreFormat | null {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  if (ALLOWED_FORMATS.has(ext as ScoreFormat)) {
    return ext as ScoreFormat;
  }
  if (fallback && ALLOWED_FORMATS.has(fallback.toLowerCase() as ScoreFormat)) {
    return fallback.toLowerCase() as ScoreFormat;
  }
  return null;
}

function sanitizeString(value: unknown, maxLen: number, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  return value.trim().slice(0, maxLen) || fallback;
}

function sanitizeTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((v): v is string => typeof v === 'string')
    .map((v) => v.trim().slice(0, 24))
    .filter(Boolean)
    .slice(0, 8);
}

function sanitizeTracks(value: unknown): ScoreTrackSummary[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, 24)
    .map((raw, idx) => {
      const item = (raw ?? {}) as Record<string, unknown>;
      const tuning = Array.isArray(item.tuning)
        ? item.tuning.filter((n): n is number => typeof n === 'number' && Number.isFinite(n)).slice(0, 12)
        : [64, 59, 55, 50, 45, 40];
      return {
        index: typeof item.index === 'number' ? item.index : idx,
        name: sanitizeString(item.name, 64, `Track ${idx + 1}`),
        stringCount: typeof item.stringCount === 'number' ? item.stringCount : tuning.length,
        tuning,
        tuningName: sanitizeString(item.tuningName, 48, 'Standard E'),
        isPercussion: Boolean(item.isPercussion),
      };
    });
}

async function listAllCloudScores(kv: KVNamespace): Promise<ScoreMetadata[]> {
  const scores: ScoreMetadata[] = [];
  let cursor: string | undefined;

  do {
    const page = await kv.list({ prefix: META_PREFIX, cursor, limit: 100 });
    const records = await Promise.all(
      page.keys.map((k) => kv.get<ScoreMetadata>(k.name, 'json')),
    );
    for (const rec of records) {
      if (rec && rec.id) {
        scores.push({ ...rec, source: 'cloud' });
      }
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);

  scores.sort((a, b) => {
    if (a.featured !== b.featured) return a.featured ? -1 : 1;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });

  return scores;
}

function mergeStageConfig(raw: Partial<StageConfig> | null): StageConfig {
  if (!raw) return { ...DEFAULT_STAGE_CONFIG };
  return {
    siteTitle: sanitizeString(raw.siteTitle, 100, DEFAULT_STAGE_CONFIG.siteTitle),
    brandName: sanitizeString(raw.brandName, 48, DEFAULT_STAGE_CONFIG.brandName),
    siteIconUrl: sanitizeString(raw.siteIconUrl, 512, ''),
    showTransparentHand:
      typeof raw.showTransparentHand === 'boolean'
        ? raw.showTransparentHand
        : DEFAULT_STAGE_CONFIG.showTransparentHand,
    handOpacity:
      typeof raw.handOpacity === 'number' && Number.isFinite(raw.handOpacity)
        ? Math.max(0.25, Math.min(1, raw.handOpacity))
        : DEFAULT_STAGE_CONFIG.handOpacity,
    live2dMode:
      raw.live2dMode === 'cubism' || raw.live2dMode === 'builtin' || raw.live2dMode === 'kudryavka'
        ? raw.live2dMode
        : DEFAULT_STAGE_CONFIG.live2dMode,
    cubismModelUrl: sanitizeString(raw.cubismModelUrl, 512, ''),
    cubismScale:
      typeof raw.cubismScale === 'number' && Number.isFinite(raw.cubismScale)
        ? Math.max(0.3, Math.min(2.5, raw.cubismScale))
        : DEFAULT_STAGE_CONFIG.cubismScale,
    cubismOffsetX:
      typeof raw.cubismOffsetX === 'number' && Number.isFinite(raw.cubismOffsetX)
        ? Math.max(-240, Math.min(240, raw.cubismOffsetX))
        : DEFAULT_STAGE_CONFIG.cubismOffsetX,
    cubismOffsetY:
      typeof raw.cubismOffsetY === 'number' && Number.isFinite(raw.cubismOffsetY)
        ? Math.max(-240, Math.min(240, raw.cubismOffsetY))
        : DEFAULT_STAGE_CONFIG.cubismOffsetY,
    showGuitarPropOverlay:
      typeof raw.showGuitarPropOverlay === 'boolean'
        ? raw.showGuitarPropOverlay
        : DEFAULT_STAGE_CONFIG.showGuitarPropOverlay,
    swayIntensity:
      typeof raw.swayIntensity === 'number' && Number.isFinite(raw.swayIntensity)
        ? Math.max(0.1, Math.min(1.5, raw.swayIntensity))
        : DEFAULT_STAGE_CONFIG.swayIntensity,
    guitarStyle: raw.guitarStyle === 'acoustic' ? 'acoustic' : 'electric',
    defaultScoreId:
      typeof raw.defaultScoreId === 'string' && raw.defaultScoreId.trim()
        ? raw.defaultScoreId.trim().slice(0, 80)
        : null,
    characterName: sanitizeString(raw.characterName, 48, DEFAULT_STAGE_CONFIG.characterName),
    stageSubtitle: sanitizeString(raw.stageSubtitle, 64, DEFAULT_STAGE_CONFIG.stageSubtitle),
    paramMapping: {
      headAngleX: sanitizeString(
        raw.paramMapping?.headAngleX,
        48,
        DEFAULT_PARAM_MAPPING.headAngleX,
      ),
      headAngleY: sanitizeString(
        raw.paramMapping?.headAngleY,
        48,
        DEFAULT_PARAM_MAPPING.headAngleY,
      ),
      headAngleZ: sanitizeString(
        raw.paramMapping?.headAngleZ,
        48,
        DEFAULT_PARAM_MAPPING.headAngleZ,
      ),
      bodyAngleX: sanitizeString(
        raw.paramMapping?.bodyAngleX,
        48,
        DEFAULT_PARAM_MAPPING.bodyAngleX,
      ),
      bodyAngleZ: sanitizeString(
        raw.paramMapping?.bodyAngleZ,
        48,
        DEFAULT_PARAM_MAPPING.bodyAngleZ,
      ),
      eyeBallX: sanitizeString(raw.paramMapping?.eyeBallX, 48, DEFAULT_PARAM_MAPPING.eyeBallX),
      mouthOpenY: sanitizeString(
        raw.paramMapping?.mouthOpenY,
        48,
        DEFAULT_PARAM_MAPPING.mouthOpenY,
      ),
      leftHandFret: sanitizeString(
        raw.paramMapping?.leftHandFret,
        48,
        DEFAULT_PARAM_MAPPING.leftHandFret,
      ),
      rightHandStrum: sanitizeString(
        raw.paramMapping?.rightHandStrum,
        48,
        DEFAULT_PARAM_MAPPING.rightHandStrum,
      ),
    },
  };
}

// --- PUBLIC API ---

app.get('/api/health', (c) => {
  return c.json({
    ok: true,
    service: 'fretstage-guitar',
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/scores', async (c) => {
  const scores = await listAllCloudScores(c.env.SCORES_KV);
  return c.json({ scores });
});

app.get('/api/scores/:id', async (c) => {
  const id = c.req.param('id');
  const meta = await c.env.SCORES_KV.get<ScoreMetadata>(`${META_PREFIX}${id}`, 'json');
  if (!meta) {
    return c.json({ error: '未找到指定曲谱' }, 404);
  }
  return c.json({ score: { ...meta, source: 'cloud' } });
});

app.get('/api/scores/:id/file', async (c) => {
  const id = c.req.param('id');
  const [meta, stream] = await Promise.all([
    c.env.SCORES_KV.get<ScoreMetadata>(`${META_PREFIX}${id}`, 'json'),
    c.env.SCORES_KV.get(`${FILE_PREFIX}${id}`, 'stream'),
  ]);

  if (!meta || !stream) {
    return c.json({ error: '曲谱文件不存在' }, 404);
  }

  const safeFilename = meta.filename.replace(/[^\w.\-() ]+/g, '_') || `${id}.${meta.format}`;
  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type':
        meta.format === 'atex' ? 'text/plain; charset=utf-8' : 'application/octet-stream',
      'Content-Disposition': `inline; filename="${safeFilename}"`,
      'Cache-Control': 'public, max-age=3600',
    },
  });
});

app.get('/api/stage-config', async (c) => {
  const raw = await c.env.SCORES_KV.get<Partial<StageConfig>>(STAGE_CONFIG_KEY, 'json');
  return c.json({ config: mergeStageConfig(raw) });
});

app.get('/api/favicon', async (c) => {
  const { value, metadata } = await c.env.SCORES_KV.getWithMetadata<{ contentType?: string }>(
    FAVICON_ASSET_KEY,
    'arrayBuffer',
  );
  if (!value) {
    return new Response(DEFAULT_FAVICON_SVG, {
      status: 200,
      headers: {
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Cache-Control': 'public, max-age=300',
      },
    });
  }
  return new Response(value, {
    status: 200,
    headers: {
      'Content-Type': metadata?.contentType || 'image/x-icon',
      'Cache-Control': 'public, max-age=3600',
    },
  });
});

// --- ADMIN API ---

app.post('/api/admin/verify', async (c) => {
  const auth = await checkAdminAuth(c.req.raw, c.env);
  return c.json({
    requiresPassword: auth.requiresPassword,
    authenticated: auth.ok,
    devMode: auth.devMode,
    error: auth.error,
  });
});

app.post('/api/admin/scores', async (c) => {
  const auth = await checkAdminAuth(c.req.raw, c.env);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status as 401 | 503);
  }

  const form = await c.req.formData();
  const fileEntry = form.get('file');
  const metaRaw = form.get('meta');

  if (!(fileEntry instanceof File)) {
    return c.json({ error: '请上传有效的 Guitar Pro 曲谱文件' }, 400);
  }

  if (fileEntry.size <= 0 || fileEntry.size > MAX_UPLOAD_BYTES) {
    return c.json({ error: '曲谱文件大小必须在 1B 到 20MB 之间' }, 400);
  }

  let parsedMeta: Record<string, unknown> = {};
  if (typeof metaRaw === 'string' && metaRaw.trim()) {
    try {
      parsedMeta = JSON.parse(metaRaw) as Record<string, unknown>;
    } catch {
      return c.json({ error: '曲谱元数据格式错误' }, 400);
    }
  }

  const format = inferFormatFromFilename(
    fileEntry.name,
    typeof parsedMeta.format === 'string' ? parsedMeta.format : undefined,
  );
  if (!format) {
    return c.json(
      { error: '仅支持 .gp / .gp3 / .gp4 / .gp5 / .gpx / .gtp / .atex 格式曲谱' },
      400,
    );
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const baseName = fileEntry.name.replace(/\.[^.]+$/, '');
  const tracks = sanitizeTracks(parsedMeta.tracks);
  const difficultyCandidate = String(parsedMeta.difficulty ?? 'intermediate') as DifficultyLevel;
  const difficulty: DifficultyLevel = ALLOWED_DIFFICULTIES.has(difficultyCandidate)
    ? difficultyCandidate
    : 'intermediate';

  const featured = Boolean(parsedMeta.featured);

  const score: ScoreMetadata = {
    id,
    title: sanitizeString(parsedMeta.title, 100, baseName || '未命名曲谱'),
    artist: sanitizeString(parsedMeta.artist, 80, '未知演奏家'),
    album: sanitizeString(parsedMeta.album, 80, ''),
    filename: sanitizeString(fileEntry.name, 140, `${id}.${format}`),
    format,
    bpm:
      typeof parsedMeta.bpm === 'number' && Number.isFinite(parsedMeta.bpm)
        ? Math.max(30, Math.min(320, Math.round(parsedMeta.bpm)))
        : 120,
    barCount:
      typeof parsedMeta.barCount === 'number' && Number.isFinite(parsedMeta.barCount)
        ? Math.max(1, Math.round(parsedMeta.barCount))
        : 1,
    trackCount:
      typeof parsedMeta.trackCount === 'number' && Number.isFinite(parsedMeta.trackCount)
        ? Math.max(1, Math.round(parsedMeta.trackCount))
        : Math.max(1, tracks.length),
    tracks,
    defaultTrackIndex:
      typeof parsedMeta.defaultTrackIndex === 'number' && Number.isFinite(parsedMeta.defaultTrackIndex)
        ? Math.max(0, Math.round(parsedMeta.defaultTrackIndex))
        : 0,
    tuningName: sanitizeString(parsedMeta.tuningName, 48, 'Standard E (EADGBE)'),
    difficulty,
    tags: sanitizeTags(parsedMeta.tags),
    description: sanitizeString(parsedMeta.description, 320, ''),
    sizeBytes: fileEntry.size,
    featured,
    createdAt: now,
    updatedAt: now,
    source: 'cloud',
  };

  if (featured) {
    const existing = await listAllCloudScores(c.env.SCORES_KV);
    await Promise.all(
      existing
        .filter((item) => item.featured)
        .map((item) =>
          c.env.SCORES_KV.put(
            `${META_PREFIX}${item.id}`,
            JSON.stringify({ ...item, featured: false, updatedAt: now }),
          ),
        ),
    );
  }

  const fileBytes = await fileEntry.arrayBuffer();
  await Promise.all([
    c.env.SCORES_KV.put(`${FILE_PREFIX}${id}`, fileBytes, {
      metadata: { filename: score.filename, format: score.format, sizeBytes: score.sizeBytes },
    }),
    c.env.SCORES_KV.put(`${META_PREFIX}${id}`, JSON.stringify(score), {
      metadata: { title: score.title, artist: score.artist, featured: score.featured },
    }),
  ]);

  logInfo('score uploaded', { id, title: score.title, format: score.format, sizeBytes: score.sizeBytes });
  return c.json({ score }, 201);
});

app.patch('/api/admin/scores/:id', async (c) => {
  const auth = await checkAdminAuth(c.req.raw, c.env);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status as 401 | 503);
  }

  const id = c.req.param('id');
  const existing = await c.env.SCORES_KV.get<ScoreMetadata>(`${META_PREFIX}${id}`, 'json');
  if (!existing) {
    return c.json({ error: '曲谱不存在' }, 404);
  }

  const body = (await c.req.json()) as Record<string, unknown>;
  const now = new Date().toISOString();
  const nextFeatured =
    typeof body.featured === 'boolean' ? body.featured : existing.featured;

  if (nextFeatured && !existing.featured) {
    const all = await listAllCloudScores(c.env.SCORES_KV);
    await Promise.all(
      all
        .filter((item) => item.id !== id && item.featured)
        .map((item) =>
          c.env.SCORES_KV.put(
            `${META_PREFIX}${item.id}`,
            JSON.stringify({ ...item, featured: false, updatedAt: now }),
          ),
        ),
    );
  }

  const difficultyCandidate = String(body.difficulty ?? existing.difficulty) as DifficultyLevel;
  const updated: ScoreMetadata = {
    ...existing,
    title: body.title !== undefined ? sanitizeString(body.title, 100, existing.title) : existing.title,
    artist: body.artist !== undefined ? sanitizeString(body.artist, 80, existing.artist) : existing.artist,
    album: body.album !== undefined ? sanitizeString(body.album, 80, '') : existing.album,
    difficulty: ALLOWED_DIFFICULTIES.has(difficultyCandidate)
      ? difficultyCandidate
      : existing.difficulty,
    tags: body.tags !== undefined ? sanitizeTags(body.tags) : existing.tags,
    description:
      body.description !== undefined
        ? sanitizeString(body.description, 320, '')
        : existing.description,
    defaultTrackIndex:
      typeof body.defaultTrackIndex === 'number' && Number.isFinite(body.defaultTrackIndex)
        ? Math.max(0, Math.round(body.defaultTrackIndex))
        : existing.defaultTrackIndex,
    featured: nextFeatured,
    updatedAt: now,
    source: 'cloud',
  };

  await c.env.SCORES_KV.put(`${META_PREFIX}${id}`, JSON.stringify(updated), {
    metadata: { title: updated.title, artist: updated.artist, featured: updated.featured },
  });

  logInfo('score updated', { id, featured: updated.featured });
  return c.json({ score: updated });
});

app.delete('/api/admin/scores/:id', async (c) => {
  const auth = await checkAdminAuth(c.req.raw, c.env);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status as 401 | 503);
  }

  const id = c.req.param('id');
  await Promise.all([
    c.env.SCORES_KV.delete(`${META_PREFIX}${id}`),
    c.env.SCORES_KV.delete(`${FILE_PREFIX}${id}`),
  ]);

  logInfo('score deleted', { id });
  return c.json({ ok: true, id });
});

app.put('/api/admin/stage-config', async (c) => {
  const auth = await checkAdminAuth(c.req.raw, c.env);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status as 401 | 503);
  }

  const body = (await c.req.json()) as Partial<StageConfig>;
  const merged = mergeStageConfig(body);
  await c.env.SCORES_KV.put(STAGE_CONFIG_KEY, JSON.stringify(merged));

  logInfo('stage config updated', {
    siteTitle: merged.siteTitle,
    brandName: merged.brandName,
    live2dMode: merged.live2dMode,
    guitarStyle: merged.guitarStyle,
  });
  return c.json({ config: merged });
});

app.post('/api/admin/favicon', async (c) => {
  const auth = await checkAdminAuth(c.req.raw, c.env);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status as 401 | 503);
  }

  const form = await c.req.formData();
  const iconEntry = form.get('icon');
  if (!(iconEntry instanceof File)) {
    return c.json({ error: '请上传有效的图标文件 (.ico / .png / .svg / .webp)' }, 400);
  }
  if (iconEntry.size <= 0 || iconEntry.size > MAX_FAVICON_BYTES) {
    return c.json({ error: '图标文件大小必须在 1B 到 1MB 之间' }, 400);
  }

  const ext = iconEntry.name.split('.').pop()?.toLowerCase() ?? '';
  const contentType = ALLOWED_ICON_MIMES[ext] || (iconEntry.type.startsWith('image/') ? iconEntry.type : '');
  if (!contentType) {
    return c.json({ error: '仅支持 .ico / .png / .svg / .webp / .jpg 图标格式' }, 400);
  }

  const bytes = await iconEntry.arrayBuffer();
  await c.env.SCORES_KV.put(FAVICON_ASSET_KEY, bytes, {
    metadata: { contentType, filename: iconEntry.name.slice(0, 120) },
  });

  const existing = await c.env.SCORES_KV.get<Partial<StageConfig>>(STAGE_CONFIG_KEY, 'json');
  const iconUrl = `/api/favicon?v=${Date.now()}`;
  const updatedConfig = mergeStageConfig({ ...existing, siteIconUrl: iconUrl });
  await c.env.SCORES_KV.put(STAGE_CONFIG_KEY, JSON.stringify(updatedConfig));

  logInfo('favicon uploaded', { contentType, sizeBytes: iconEntry.size });
  return c.json({ iconUrl, config: updatedConfig });
});

app.delete('/api/admin/favicon', async (c) => {
  const auth = await checkAdminAuth(c.req.raw, c.env);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status as 401 | 503);
  }

  await c.env.SCORES_KV.delete(FAVICON_ASSET_KEY);
  const existing = await c.env.SCORES_KV.get<Partial<StageConfig>>(STAGE_CONFIG_KEY, 'json');
  const updatedConfig = mergeStageConfig({ ...existing, siteIconUrl: '' });
  await c.env.SCORES_KV.put(STAGE_CONFIG_KEY, JSON.stringify(updatedConfig));

  logInfo('favicon reset to default');
  return c.json({ config: updatedConfig });
});

app.notFound(async (c) => {
  if (c.req.path.startsWith('/api/')) {
    return c.json({ error: 'API 路径不存在' }, 404);
  }
  return c.text('Not Found', 404);
});

app.onError((err, c) => {
  logError('unhandled worker error', err, { path: c.req.path, method: c.req.method });
  return c.json({ error: '服务器内部错误，请稍后重试' }, 500);
});

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return app.fetch(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
