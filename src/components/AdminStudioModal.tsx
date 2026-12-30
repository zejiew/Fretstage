import { useEffect, useRef, useState } from 'react';
import { importer, Settings } from '@coderline/alphatab';
import {
  CheckCircle2,
  CloudUpload,
  Download,
  FileMusic,
  Globe,
  Hand,
  ImagePlus,
  KeyRound,
  Library,
  Loader2,
  Lock,
  Play,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  deleteScore,
  resetFavicon,
  saveStageConfig,
  updateScore,
  uploadFavicon,
  uploadScore,
  verifyAdminToken,
} from '../lib/api';
import { STANDARD_6_TUNING, describeTuning } from '../lib/musicTheory';
import type {
  AuthStatusResponse,
  DifficultyLevel,
  ScoreFormat,
  ScoreMetadata,
  ScoreTrackSummary,
  StageConfig,
} from '../types/guitar';

interface AdminStudioModalProps {
  isOpen: boolean;
  initialTab: 'upload' | 'library' | 'live2d';
  cloudScores: ScoreMetadata[];
  stageConfig: StageConfig;
  onClose: () => void;
  onScoresMutated: (selectScoreId?: string) => Promise<void>;
  onStageConfigSaved: (nextConfig: StageConfig) => void;
  onPlayScore: (id: string) => void;
}

const ADMIN_TOKEN_STORAGE_KEY = 'fretstage_admin_token';

const DIFFICULTY_OPTIONS: Array<{ value: DifficultyLevel; label: string }> = [
  { value: 'beginner', label: '入门 Beginner' },
  { value: 'intermediate', label: '进阶 Intermediate' },
  { value: 'advanced', label: '高手 Advanced' },
  { value: 'virtuoso', label: '大师 Virtuoso' },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function AdminStudioModal({
  isOpen,
  initialTab,
  cloudScores,
  stageConfig,
  onClose,
  onScoresMutated,
  onStageConfigSaved,
  onPlayScore,
}: AdminStudioModalProps) {
  const [tab, setTab] = useState<'upload' | 'library' | 'live2d'>(initialTab);
  const [adminToken, setAdminToken] = useState(
    () => sessionStorage.getItem(ADMIN_TOKEN_STORAGE_KEY) ?? '',
  );
  const [tokenInput, setTokenInput] = useState('');
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [authChecking, setAuthChecking] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Upload form state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [parsedFormat, setParsedFormat] = useState<ScoreFormat>('gp5');
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [album, setAlbum] = useState('');
  const [bpm, setBpm] = useState(120);
  const [barCount, setBarCount] = useState(1);
  const [tracks, setTracks] = useState<ScoreTrackSummary[]>([]);
  const [defaultTrackIndex, setDefaultTrackIndex] = useState(0);
  const [tuningName, setTuningName] = useState('Standard E (EADGBE)');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('intermediate');
  const [tagsInput, setTagsInput] = useState('');
  const [description, setDescription] = useState('');
  const [featured, setFeatured] = useState(false);
  const [parseNotice, setParseNotice] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadBanner, setUploadBanner] = useState<{
    kind: 'ok' | 'err';
    text: string;
    scoreId?: string;
  } | null>(null);

  // Library actions state
  const [busyScoreId, setBusyScoreId] = useState<string | null>(null);

  // Stage config & favicon form state
  const faviconInputRef = useRef<HTMLInputElement | null>(null);
  const [draftConfig, setDraftConfig] = useState<StageConfig>(stageConfig);
  const [savingConfig, setSavingConfig] = useState(false);
  const [uploadingIcon, setUploadingIcon] = useState(false);
  const [configBanner, setConfigBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null,
  );

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
      setDraftConfig(stageConfig);
      setUploadBanner(null);
      setConfigBanner(null);
    }
  }, [isOpen, initialTab, stageConfig]);

  // Verify admin access when modal opens
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setAuthChecking(true);
    setAuthError(null);
    verifyAdminToken(adminToken)
      .then((res) => {
        if (!active) return;
        setAuthStatus(res);
      })
      .catch(() => {
        if (!active) return;
        setAuthStatus({ requiresPassword: true, authenticated: false, devMode: false });
      })
      .finally(() => {
        if (active) setAuthChecking(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, adminToken]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthChecking(true);
    setAuthError(null);
    try {
      const res = await verifyAdminToken(tokenInput);
      setAuthStatus(res);
      if (res.authenticated) {
        setAdminToken(tokenInput);
        sessionStorage.setItem(ADMIN_TOKEN_STORAGE_KEY, tokenInput);
        setTokenInput('');
      } else {
        setAuthError('管理员密码不正确，请重试');
      }
    } catch {
      setAuthError('验证请求失败，请检查网络连接');
    } finally {
      setAuthChecking(false);
    }
  };

  const handleFilePicked = async (file: File) => {
    setSelectedFile(file);
    setUploadBanner(null);
    setParseNotice('正在客户端自动解析 Guitar Pro 曲谱元数据...');

    const ext = (file.name.split('.').pop()?.toLowerCase() ?? 'gp5') as ScoreFormat;
    const validExts: ScoreFormat[] = ['gp', 'gp3', 'gp4', 'gp5', 'gpx', 'gtp', 'atex'];
    const fmt: ScoreFormat = validExts.includes(ext) ? ext : 'gp5';
    setParsedFormat(fmt);

    const fallbackTitle = file.name.replace(/\.[^.]+$/, '');
    setTitle(fallbackTitle);

    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      const settings = new Settings();
      const score =
        fmt === 'atex'
          ? importer.ScoreLoader.loadAlphaTex(new TextDecoder().decode(buf), settings)
          : importer.ScoreLoader.loadScoreFromBytes(buf, settings);

      const extractedTracks: ScoreTrackSummary[] = score.tracks.map((tr, idx) => {
        const staff = tr.staves[0];
        const tun =
          staff && staff.tuning && staff.tuning.length > 0
            ? Array.from(staff.tuning)
            : STANDARD_6_TUNING;
        return {
          index: idx,
          name: tr.name || `Track ${idx + 1}`,
          stringCount: tun.length,
          tuning: tun,
          tuningName: describeTuning(tun),
          isPercussion: Boolean(staff?.isPercussion),
        };
      });

      const bestGuitar = extractedTracks.find((t) => !t.isPercussion && t.stringCount >= 4);
      const pickedIdx = bestGuitar ? bestGuitar.index : 0;

      setTitle(score.title?.trim() || fallbackTitle);
      setArtist(score.artist?.trim() || '未知演奏家');
      setAlbum(score.album?.trim() || '');
      setBpm(score.tempo || 120);
      setBarCount(score.masterBars.length || 1);
      setTracks(extractedTracks);
      setDefaultTrackIndex(pickedIdx);
      setTuningName(extractedTracks[pickedIdx]?.tuningName ?? 'Standard E (EADGBE)');
      setParseNotice(
        `解析成功：共 ${extractedTracks.length} 条音轨 · ${score.masterBars.length} 小节 · ${score.tempo || 120} BPM`,
      );
    } catch (err) {
      setTracks([]);
      setDefaultTrackIndex(0);
      setParseNotice(
        `已选中文件（本地预解析提示：${err instanceof Error ? err.message : '将直接上传原始文件'}）`,
      );
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setUploadBanner({ kind: 'err', text: '请先选择要上传的 GP 曲谱文件' });
      return;
    }

    setUploading(true);
    setUploadBanner(null);
    try {
      const tags = tagsInput
        .split(/[,，\s]+/)
        .map((t) => t.trim())
        .filter(Boolean);

      const created = await uploadScore(
        {
          file: selectedFile,
          title: title.trim() || selectedFile.name.replace(/\.[^.]+$/, ''),
          artist: artist.trim() || '未知演奏家',
          album: album.trim(),
          format: parsedFormat,
          bpm,
          barCount,
          trackCount: Math.max(1, tracks.length),
          tracks,
          defaultTrackIndex,
          tuningName,
          difficulty,
          tags,
          description: description.trim(),
          featured,
        },
        adminToken,
      );

      await onScoresMutated();
      setSelectedFile(null);
      setTitle('');
      setArtist('');
      setAlbum('');
      setTagsInput('');
      setDescription('');
      setParseNotice(null);
      setUploadBanner({
        kind: 'ok',
        text: `《${created.title}》已上传至 Cloudflare 曲谱库！`,
        scoreId: created.id,
      });
    } catch (err) {
      setUploadBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : '上传失败，请检查权限或文件格式',
      });
    } finally {
      setUploading(false);
    }
  };

  const handleToggleFeatured = async (score: ScoreMetadata) => {
    setBusyScoreId(score.id);
    try {
      await updateScore(score.id, { featured: !score.featured }, adminToken);
      await onScoresMutated();
    } finally {
      setBusyScoreId(null);
    }
  };

  const handleDeleteScore = async (score: ScoreMetadata) => {
    if (!window.confirm(`确定从 Cloudflare 云端删除曲谱《${score.title}》吗？`)) return;
    setBusyScoreId(score.id);
    try {
      await deleteScore(score.id, adminToken);
      await onScoresMutated();
    } finally {
      setBusyScoreId(null);
    }
  };

  const handleSaveStageConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    setConfigBanner(null);
    try {
      const saved = await saveStageConfig(draftConfig, adminToken);
      onStageConfigSaved(saved);
      setConfigBanner({ kind: 'ok', text: '站点名称、图标与 Live2D 舞台配置已持久化至 Cloudflare KV！' });
    } catch (err) {
      setConfigBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : '保存失败',
      });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleFaviconPicked = async (file: File) => {
    setUploadingIcon(true);
    setConfigBanner(null);
    try {
      const { config } = await uploadFavicon(file, adminToken);
      setDraftConfig(config);
      onStageConfigSaved(config);
      setConfigBanner({ kind: 'ok', text: `网站图标已更新为 ${file.name} 并同步至全站！` });
    } catch (err) {
      setConfigBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : '上传图标失败',
      });
    } finally {
      setUploadingIcon(false);
    }
  };

  const handleResetFavicon = async () => {
    setUploadingIcon(true);
    setConfigBanner(null);
    try {
      const config = await resetFavicon(adminToken);
      setDraftConfig(config);
      onStageConfigSaved(config);
      setConfigBanner({ kind: 'ok', text: '已恢复 Fretstage 弦影工坊默认图标。' });
    } catch (err) {
      setConfigBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : '恢复默认图标失败',
      });
    } finally {
      setUploadingIcon(false);
    }
  };

  const isAuthenticated = Boolean(authStatus?.authenticated);

  return (
    <div
      className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#0E131E] shadow-[0_32px_90px_rgba(0,0,0,0.75)]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/30">
              <CloudUpload className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">Cloudflare 后台曲谱与 Live2D 管理</h2>
              <p className="text-xs text-slate-400">
                上传 Guitar Pro (.gp / .gp3 / .gp4 / .gp5 / .gpx) 曲谱并同步全站 Live2D 角色配置
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {authStatus?.devMode && (
              <span className="rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-300">
                本地开发免密模式
              </span>
            )}
            {authStatus?.authenticated && authStatus.requiresPassword && (
              <button
                type="button"
                onClick={() => {
                  sessionStorage.removeItem(ADMIN_TOKEN_STORAGE_KEY);
                  setAdminToken('');
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-white/10"
              >
                <Lock className="h-3 w-3" />
                锁定后台
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex gap-1 border-b border-white/10 bg-black/25 px-6 pt-3">
          {[
            { id: 'upload' as const, label: '上传 GP 曲谱', icon: CloudUpload },
            {
              id: 'library' as const,
              label: `云端曲谱库 (${cloudScores.length})`,
              icon: Library,
            },
            { id: 'live2d' as const, label: '站点外观与 Live2D 设置', icon: Sparkles },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-xs font-semibold transition ${
                  active
                    ? 'border-amber-400 text-amber-300'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {authChecking ? (
            <div className="flex flex-col items-center justify-center gap-3 py-16 text-slate-300">
              <Loader2 className="h-7 w-7 animate-spin text-sky-400" />
              <span className="text-sm">正在验证 Cloudflare 后台权限...</span>
            </div>
          ) : !isAuthenticated ? (
            <form
              onSubmit={handleUnlock}
              className="mx-auto my-8 max-w-md rounded-2xl border border-white/12 bg-white/[0.03] p-6"
            >
              <div className="mb-4 flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/20 text-sky-300">
                  <KeyRound className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">管理员身份验证</h3>
                  <p className="text-xs text-slate-400">
                    请输入 Cloudflare Worker Secret 中设置的 <code className="text-amber-300">ADMIN_PASSWORD</code>
                  </p>
                </div>
              </div>
              <input
                type="password"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="输入后台密码..."
                className="w-full rounded-xl border border-white/15 bg-black/40 px-3.5 py-2.5 text-sm text-white outline-none focus:border-sky-400"
                autoFocus
              />
              {authError && <p className="mt-2 text-xs text-rose-400">{authError}</p>}
              <button
                type="submit"
                className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-sky-400"
              >
                <ShieldCheck className="h-4 w-4" />
                验证并进入后台
              </button>
            </form>
          ) : tab === 'upload' ? (
            <form onSubmit={handleUploadSubmit} className="space-y-5">
              {/* Drag & Drop File Zone */}
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const file = e.dataTransfer.files?.[0];
                  if (file) void handleFilePicked(file);
                }}
                onClick={() => fileInputRef.current?.click()}
                className="group flex cursor-pointer flex-col items-center justify-center gap-2.5 rounded-2xl border-2 border-dashed border-white/15 bg-white/[0.02] px-6 py-8 text-center transition hover:border-amber-400/50 hover:bg-amber-500/[0.04]"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".gp,.gp3,.gp4,.gp5,.gpx,.gtp,.atex"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleFilePicked(f);
                  }}
                />
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-300 transition group-hover:scale-105">
                  <FileMusic className="h-6 w-6" />
                </div>
                {selectedFile ? (
                  <div>
                    <p className="text-sm font-semibold text-white">{selectedFile.name}</p>
                    <p className="mt-0.5 text-xs text-slate-400">
                      {formatBytes(selectedFile.size)} · 点击或拖入新文件可替换
                    </p>
                  </div>
                ) : (
                  <div>
                    <p className="text-sm font-semibold text-slate-100">
                      拖放 Guitar Pro 曲谱到这里，或点击选择文件
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                      支持 .gp / .gp3 / .gp4 / .gp5 / .gpx / .gtp / .atex（最大 20MB，自动识别音轨与调弦）
                    </p>
                  </div>
                )}
                {parseNotice && (
                  <p className="mt-1 rounded-lg border border-sky-400/25 bg-sky-500/10 px-3 py-1 text-xs text-sky-200">
                    {parseNotice}
                  </p>
                )}
              </div>

              {/* Metadata Form Grid */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">曲谱标题 *</label>
                  <input
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="例如：Canon Rock"
                    className="w-full rounded-xl border border-white/12 bg-black/35 px-3 py-2 text-sm text-white outline-none focus:border-amber-400"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">演奏家 / 作者</label>
                  <input
                    value={artist}
                    onChange={(e) => setArtist(e.target.value)}
                    placeholder="例如：JerryC / 押尾桑"
                    className="w-full rounded-xl border border-white/12 bg-black/35 px-3 py-2 text-sm text-white outline-none focus:border-amber-400"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">默认展示音轨</label>
                  <select
                    value={defaultTrackIndex}
                    onChange={(e) => {
                      const idx = Number(e.target.value);
                      setDefaultTrackIndex(idx);
                      if (tracks[idx]) setTuningName(tracks[idx].tuningName);
                    }}
                    className="w-full rounded-xl border border-white/12 bg-[#121826] px-3 py-2 text-sm text-white outline-none focus:border-amber-400"
                  >
                    {tracks.length > 0 ? (
                      tracks.map((tr) => (
                        <option key={tr.index} value={tr.index}>
                          #{tr.index + 1} {tr.name} ({tr.tuningName})
                        </option>
                      ))
                    ) : (
                      <option value={0}>Track 1 (默认主吉他轨)</option>
                    )}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">难度评级</label>
                  <select
                    value={difficulty}
                    onChange={(e) => setDifficulty(e.target.value as DifficultyLevel)}
                    className="w-full rounded-xl border border-white/12 bg-[#121826] px-3 py-2 text-sm text-white outline-none focus:border-amber-400"
                  >
                    {DIFFICULTY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    速度 (BPM) & 调弦
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min={30}
                      max={320}
                      value={bpm}
                      onChange={(e) => setBpm(Number(e.target.value) || 120)}
                      className="w-24 rounded-xl border border-white/12 bg-black/35 px-3 py-2 font-mono text-sm text-white outline-none focus:border-amber-400"
                    />
                    <input
                      value={tuningName}
                      onChange={(e) => setTuningName(e.target.value)}
                      className="flex-1 rounded-xl border border-white/12 bg-black/35 px-3 py-2 text-sm text-white outline-none focus:border-amber-400"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    标签（逗号分隔）
                  </label>
                  <input
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                    placeholder="指弹, 电吉他, Solo"
                    className="w-full rounded-xl border border-white/12 bg-black/35 px-3 py-2 text-sm text-white outline-none focus:border-amber-400"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">曲谱简介（可选）</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="记录指法要点、变调夹位置或音色建议..."
                  className="w-full rounded-xl border border-white/12 bg-black/35 px-3 py-2 text-sm text-white outline-none focus:border-amber-400"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-200">
                  <input
                    type="checkbox"
                    checked={featured}
                    onChange={(e) => setFeatured(e.target.checked)}
                    className="h-4 w-4 rounded accent-amber-400"
                  />
                  设为默认推荐曲谱（打开网页自动加载）
                </label>

                <button
                  type="submit"
                  disabled={uploading || !selectedFile}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-5 py-2.5 text-sm font-bold text-slate-950 shadow-lg transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {uploading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CloudUpload className="h-4 w-4" />
                  )}
                  {uploading ? '正在上传至 Cloudflare...' : '上传并发布曲谱'}
                </button>
              </div>

              {uploadBanner && (
                <div
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
                    uploadBanner.kind === 'ok'
                      ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                      : 'border-rose-400/35 bg-rose-500/15 text-rose-200'
                  }`}
                >
                  <span className="inline-flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    {uploadBanner.text}
                  </span>
                  {uploadBanner.scoreId && (
                    <button
                      type="button"
                      onClick={() => {
                        onPlayScore(uploadBanner.scoreId!);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-400 px-3 py-1 font-bold text-slate-950 hover:bg-emerald-300"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      立即上台演奏
                    </button>
                  )}
                </div>
              )}
            </form>
          ) : tab === 'library' ? (
            <div className="space-y-3">
              {cloudScores.length === 0 ? (
                <div className="rounded-2xl border border-white/10 bg-white/[0.02] py-14 text-center">
                  <FileMusic className="mx-auto h-9 w-9 text-slate-500" />
                  <p className="mt-3 text-sm font-medium text-slate-300">
                    云端曲谱库还是空的
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    切换到“上传 GP 曲谱”即可将您的 Guitar Pro 文件上传至 Cloudflare KV
                  </p>
                  <button
                    type="button"
                    onClick={() => setTab('upload')}
                    className="mt-4 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400"
                  >
                    去上传第一首 GP 谱
                  </button>
                </div>
              ) : (
                cloudScores.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 transition hover:border-white/20"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-bold text-white">
                          {item.title}
                        </span>
                        <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-300 uppercase">
                          .{item.format}
                        </span>
                        {item.featured && (
                          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                            ★ 首页推荐
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-slate-400">
                        {item.artist} · {item.bpm} BPM · {item.tuningName} · {item.trackCount} 轨 ·{' '}
                        {formatBytes(item.sizeBytes)}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          onPlayScore(item.id);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-sky-500/20 px-2.5 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/30"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        演奏
                      </button>
                      <button
                        type="button"
                        disabled={busyScoreId === item.id}
                        onClick={() => void handleToggleFeatured(item)}
                        title={item.featured ? '取消首页推荐' : '设为首页推荐'}
                        className={`rounded-lg border p-1.5 transition ${
                          item.featured
                            ? 'border-amber-400/50 bg-amber-500/20 text-amber-300'
                            : 'border-white/10 bg-white/5 text-slate-400 hover:text-amber-300'
                        }`}
                      >
                        <Star className={`h-3.5 w-3.5 ${item.featured ? 'fill-current' : ''}`} />
                      </button>
                      <a
                        href={`/api/scores/${encodeURIComponent(item.id)}/file`}
                        download={item.filename}
                        title="下载原始 GP 文件"
                        className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </a>
                      <button
                        type="button"
                        disabled={busyScoreId === item.id}
                        onClick={() => void handleDeleteScore(item)}
                        title="删除曲谱"
                        className="rounded-lg border border-rose-500/25 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/25"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : (
            <form onSubmit={handleSaveStageConfig} className="space-y-5">
              {/* Site Branding: Custom Webpage Title & Favicon ICO */}
              <div className="space-y-4 rounded-2xl border border-amber-400/20 bg-amber-500/[0.04] p-4">
                <div className="flex items-center gap-2">
                  <Globe className="h-4 w-4 text-amber-300" />
                  <h3 className="text-xs font-bold text-amber-200">
                    网站名称与 ICO 图标自定义（实时生效并同步至 Cloudflare KV）
                  </h3>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-300">
                      网页标签标题 (Document Title)
                    </label>
                    <input
                      value={draftConfig.siteTitle}
                      onChange={(e) =>
                        setDraftConfig((prev) => ({ ...prev, siteTitle: e.target.value }))
                      }
                      placeholder="Fretstage 弦影工坊 — 可视化吉他演奏舞台"
                      className="w-full rounded-xl border border-white/12 bg-black/35 px-3 py-2 text-sm text-white outline-none focus:border-amber-400"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-300">
                      顶部品牌名称
                    </label>
                    <input
                      value={draftConfig.brandName}
                      onChange={(e) =>
                        setDraftConfig((prev) => ({ ...prev, brandName: e.target.value }))
                      }
                      placeholder="Fretstage 弦影工坊"
                      className="w-full rounded-xl border border-white/12 bg-black/35 px-3 py-2 text-sm text-white outline-none focus:border-amber-400"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/15 bg-black/40">
                    <img
                      src={draftConfig.siteIconUrl || '/api/favicon'}
                      alt="网站 ICO 预览"
                      className="h-9 w-9 object-contain"
                    />
                  </div>

                  <div className="min-w-[200px] flex-1">
                    <label className="mb-1 block text-xs font-medium text-slate-300">
                      网站 ICO / 图标地址（支持直接上传或填写外部 URL）
                    </label>
                    <input
                      value={draftConfig.siteIconUrl}
                      onChange={(e) =>
                        setDraftConfig((prev) => ({ ...prev, siteIconUrl: e.target.value }))
                      }
                      placeholder="/api/favicon 或 https://example.com/favicon.ico"
                      className="w-full rounded-xl border border-white/12 bg-black/40 px-3 py-1.5 font-mono text-xs text-white outline-none focus:border-amber-400"
                    />
                  </div>

                  <div className="flex items-center gap-2 pt-4 sm:pt-0">
                    <input
                      ref={faviconInputRef}
                      type="file"
                      accept=".ico,.png,.svg,.webp,.jpg,.jpeg,image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleFaviconPicked(f);
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      disabled={uploadingIcon}
                      onClick={() => faviconInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/35 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25 disabled:opacity-50"
                    >
                      {uploadingIcon ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ImagePlus className="h-3.5 w-3.5" />
                      )}
                      上传 ICO/图标
                    </button>
                    {draftConfig.siteIconUrl && (
                      <button
                        type="button"
                        disabled={uploadingIcon}
                        onClick={() => void handleResetFavicon()}
                        title="恢复默认图标"
                        className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 px-2.5 py-2 text-xs text-slate-300 hover:bg-white/10"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        恢复默认
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Translucent Hand Overlay & Live2D Stage Controls */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                      <Hand className="h-3.5 w-3.5 text-sky-400" />
                      指板透明模拟手指
                    </span>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-300">
                      <input
                        type="checkbox"
                        checked={draftConfig.showTransparentHand}
                        onChange={(e) =>
                          setDraftConfig((prev) => ({
                            ...prev,
                            showTransparentHand: e.target.checked,
                          }))
                        }
                        className="h-4 w-4 accent-sky-400"
                      />
                      默认开启
                    </label>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-400">
                    <span>透明手指显色深度</span>
                    <span className="font-mono text-sky-300">
                      {Math.round(draftConfig.handOpacity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.25}
                    max={1.0}
                    step={0.05}
                    value={draftConfig.handOpacity}
                    onChange={(e) =>
                      setDraftConfig((prev) => ({
                        ...prev,
                        handOpacity: Number(e.target.value),
                      }))
                    }
                    className="mt-1 w-full cursor-pointer accent-sky-400"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Live2D 引擎模式</label>
                  <select
                    value={draftConfig.live2dMode}
                    onChange={(e) =>
                      setDraftConfig((prev) => ({
                        ...prev,
                        live2dMode: e.target.value as 'kudryavka' | 'builtin' | 'cubism',
                      }))
                    }
                    className="w-full rounded-xl border border-white/12 bg-[#121826] px-3 py-2 text-sm text-white outline-none focus:border-sky-400"
                  >
                    <option value="kudryavka">库特公 · 2.5D 持吉他舞台（默认）</option>
                    <option value="builtin">内置原创 2.5D 吉他手（弦音）</option>
                    <option value="cubism">自定义 Live2D Cubism 4 (.model3.json)</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">默认吉他视觉风格</label>
                  <select
                    value={draftConfig.guitarStyle}
                    onChange={(e) =>
                      setDraftConfig((prev) => ({
                        ...prev,
                        guitarStyle: e.target.value as 'electric' | 'acoustic',
                      }))
                    }
                    className="w-full rounded-xl border border-white/12 bg-[#121826] px-3 py-2 text-sm text-white outline-none focus:border-sky-400"
                  >
                    <option value="electric">电吉他 Electric（双线圈拾音器）</option>
                    <option value="acoustic">民谣木吉他 Acoustic（音孔共鸣面板）</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">角色展示名称</label>
                  <input
                    value={draftConfig.characterName}
                    onChange={(e) =>
                      setDraftConfig((prev) => ({ ...prev, characterName: e.target.value }))
                    }
                    className="w-full rounded-xl border border-white/12 bg-black/35 px-3 py-2 text-sm text-white outline-none focus:border-sky-400"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Live2D 律动摇摆幅度 ({Math.round(draftConfig.swayIntensity * 100)}%)
                  </label>
                  <input
                    type="range"
                    min={0.1}
                    max={1.5}
                    step={0.05}
                    value={draftConfig.swayIntensity}
                    onChange={(e) =>
                      setDraftConfig((prev) => ({
                        ...prev,
                        swayIntensity: Number(e.target.value),
                      }))
                    }
                    className="mt-1 w-full cursor-pointer accent-amber-400"
                  />
                </div>
              </div>

              {/* Cubism 4 Model Configuration */}
              <div className="rounded-2xl border border-sky-400/20 bg-sky-500/[0.05] p-4 space-y-4">
                <div>
                  <h3 className="text-xs font-bold text-sky-200">
                    自定义 Live2D Cubism 4 模型接入 (.model3.json)
                  </h3>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    粘贴允许 CORS 跨域访问的 `.model3.json` 链接（例如您托管在 R2 / CDN 的持吉他 Live2D 角色），系统将实时把吉他品格、扫弦与节拍映射到下方 Cubism 参数。
                  </p>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    model3.json 地址
                  </label>
                  <input
                    type="url"
                    value={draftConfig.cubismModelUrl}
                    onChange={(e) =>
                      setDraftConfig((prev) => ({ ...prev, cubismModelUrl: e.target.value }))
                    }
                    placeholder="https://your-cdn.example.com/live2d/guitarist/model.model3.json"
                    className="w-full rounded-xl border border-white/12 bg-black/40 px-3 py-2 font-mono text-xs text-white outline-none focus:border-sky-400"
                  />
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-300">
                      缩放 Scale ({draftConfig.cubismScale.toFixed(2)}x)
                    </label>
                    <input
                      type="range"
                      min={0.4}
                      max={2.0}
                      step={0.05}
                      value={draftConfig.cubismScale}
                      onChange={(e) =>
                        setDraftConfig((prev) => ({
                          ...prev,
                          cubismScale: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-sky-400"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-300">
                      水平偏移 X ({draftConfig.cubismOffsetX}px)
                    </label>
                    <input
                      type="range"
                      min={-150}
                      max={150}
                      step={5}
                      value={draftConfig.cubismOffsetX}
                      onChange={(e) =>
                        setDraftConfig((prev) => ({
                          ...prev,
                          cubismOffsetX: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-sky-400"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-300">
                      垂直偏移 Y ({draftConfig.cubismOffsetY}px)
                    </label>
                    <input
                      type="range"
                      min={-150}
                      max={150}
                      step={5}
                      value={draftConfig.cubismOffsetY}
                      onChange={(e) =>
                        setDraftConfig((prev) => ({
                          ...prev,
                          cubismOffsetY: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-sky-400"
                    />
                  </div>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-3">
                  {(
                    [
                      ['leftHandFret', '左手按品参数 ID'],
                      ['rightHandStrum', '右手扫弦参数 ID'],
                      ['headAngleZ', '节拍摇头参数 ID'],
                      ['headAngleX', '头部左右参数 ID'],
                      ['bodyAngleZ', '身体律动参数 ID'],
                      ['mouthOpenY', '嘴型同步参数 ID'],
                    ] as const
                  ).map(([key, label]) => (
                    <div key={key}>
                      <label className="mb-1 block text-[11px] text-slate-400">{label}</label>
                      <input
                        value={draftConfig.paramMapping[key]}
                        onChange={(e) =>
                          setDraftConfig((prev) => ({
                            ...prev,
                            paramMapping: {
                              ...prev.paramMapping,
                              [key]: e.target.value,
                            },
                          }))
                        }
                        className="w-full rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 font-mono text-[11px] text-sky-200 outline-none focus:border-sky-400"
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-end gap-3">
                <button
                  type="submit"
                  disabled={savingConfig}
                  className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-5 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
                >
                  {savingConfig ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  保存舞台配置至 Cloudflare
                </button>
              </div>

              {configBanner && (
                <div
                  className={`rounded-xl border px-4 py-2.5 text-xs ${
                    configBanner.kind === 'ok'
                      ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                      : 'border-rose-400/35 bg-rose-500/15 text-rose-200'
                  }`}
                >
                  {configBanner.text}
                </div>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
