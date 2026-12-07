import {
  BadRequestException,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';

export interface MusicTrackDto {
  filename: string;
  title: string;
  sizeBytes: number;
  mimeType: string;
  url: string;
  updatedAt: string;
}

const ALLOWED_AUDIO_EXTS = new Map<string, string>([
  ['.mp3', 'audio/mpeg'],
  ['.m4a', 'audio/mp4'],
  ['.ogg', 'audio/ogg'],
  ['.wav', 'audio/wav'],
]);

const BUILTIN_MUSIC_TRACKS: MusicTrackDto[] = [
  {
    filename: 'preset-made-for-me-jvke-zvc',
    title: 'Made For Me - JVKE & ZVC',
    sizeBytes: 0,
    mimeType: 'video/youtube',
    url: 'https://www.youtube.com/watch?v=OVlxbGND20A',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

function formatTrackTitle(filename: string): string {
  const stem = path.basename(filename, path.extname(filename));
  const cleaned = stem.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return filename;
  return cleaned.replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function sanitizeBaseName(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-_ ]+/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'track';
}

@Injectable()
export class MusicService implements OnModuleInit {
  private readonly musicDir = path.resolve(process.cwd(), 'uploads', 'music');

  onModuleInit(): void {
    this.ensureDir();
  }

  private ensureDir(): void {
    if (!fs.existsSync(this.musicDir)) {
      fs.mkdirSync(this.musicDir, { recursive: true });
    }
  }

  listTracks(): MusicTrackDto[] {
    this.ensureDir();
    const entries = fs.readdirSync(this.musicDir, { withFileTypes: true });
    const tracks: MusicTrackDto[] = [];

    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      const mimeType = ALLOWED_AUDIO_EXTS.get(ext);
      if (!mimeType) continue;

      const fullPath = path.join(this.musicDir, entry.name);
      const stat = fs.statSync(fullPath);
      tracks.push({
        filename: entry.name,
        title: formatTrackTitle(entry.name),
        sizeBytes: stat.size,
        mimeType,
        url: `/api/music/file/${encodeURIComponent(entry.name)}`,
        updatedAt: stat.mtime.toISOString(),
      });
    }

    tracks.sort(
      (a, b) =>
        new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );
    return [...tracks, ...BUILTIN_MUSIC_TRACKS];
  }

  saveUploadedFile(
    file: Express.Multer.File | undefined,
    customTitle?: string,
  ): MusicTrackDto {
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new BadRequestException('File audio wajib dipilih.');
    }

    const ext = path.extname(file.originalname || '').toLowerCase();
    const mimeType = ALLOWED_AUDIO_EXTS.get(ext);
    if (!mimeType) {
      throw new BadRequestException(
        'Format audio harus .mp3, .m4a, .ogg, atau .wav.',
      );
    }

    this.ensureDir();

    const baseFromInput = customTitle?.trim()
      ? sanitizeBaseName(customTitle)
      : sanitizeBaseName(path.basename(file.originalname, ext));

    let filename = `${baseFromInput}${ext}`;
    let fullPath = path.join(this.musicDir, filename);
    if (fs.existsSync(fullPath)) {
      filename = `${baseFromInput}-${Date.now().toString(36)}${ext}`;
      fullPath = path.join(this.musicDir, filename);
    }

    fs.writeFileSync(fullPath, file.buffer);
    const stat = fs.statSync(fullPath);

    return {
      filename,
      title: customTitle?.trim() || formatTrackTitle(filename),
      sizeBytes: stat.size,
      mimeType,
      url: `/api/music/file/${encodeURIComponent(filename)}`,
      updatedAt: stat.mtime.toISOString(),
    };
  }

  resolveSafeFilePath(filenameRaw: string): {
    filePath: string;
    mimeType: string;
  } {
    this.ensureDir();
    const safeName = path.basename(filenameRaw || '');
    if (
      !safeName ||
      safeName !== filenameRaw ||
      safeName.includes('..') ||
      safeName.includes('/') ||
      safeName.includes('\\')
    ) {
      throw new BadRequestException('Nama file tidak valid.');
    }

    const ext = path.extname(safeName).toLowerCase();
    const mimeType = ALLOWED_AUDIO_EXTS.get(ext);
    if (!mimeType) {
      throw new NotFoundException('File musik tidak ditemukan.');
    }

    const filePath = path.join(this.musicDir, safeName);
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      throw new NotFoundException('File musik tidak ditemukan.');
    }

    return { filePath, mimeType };
  }

  deleteTrack(filenameRaw: string): void {
    if (filenameRaw.startsWith('preset-')) {
      throw new BadRequestException('Lagu bawaan tidak dapat dihapus.');
    }
    const { filePath } = this.resolveSafeFilePath(filenameRaw);
    fs.unlinkSync(filePath);
  }
}
