import { createHash } from 'node:crypto';
import { mkdir, rename, stat, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export type CachedAudio = {
    key: string;
    file: string;
    size: number;
    mimetype: string;
    extension: string;
    cached: boolean;
    references: number;
};

export class PlayAudioCache {
    private readonly entries = new Map<string, CachedAudio>();
    private totalBytes = 0;
    private mutation = Promise.resolve();

    private readonly directory: string;
    private readonly maxBytes: number;

    constructor(
        directory = join(tmpdir(), 'yae-play-cache'),
        maxBytes = 60 * 1024 * 1024
    ) {
        this.directory = directory;
        this.maxBytes = maxBytes;
    }

    async acquire(key: string): Promise<CachedAudio | undefined> {
        const entry = this.entries.get(key);
        if (!entry) return undefined;

        entry.references++;
        try {
            const file = await stat(entry.file);
            if (file.size !== entry.size) {
                entry.references--;
                await this.remove(entry);
                return undefined;
            }
        } catch {
            entry.references--;
            await this.remove(entry);
            return undefined;
        }

        this.entries.delete(key);
        this.entries.set(key, entry);
        return entry;
    }

    async store(
        key: string,
        file: string,
        mimetype: string,
        extension: string
    ): Promise<CachedAudio> {
        const { size } = await stat(file);
        if (size > this.maxBytes) {
            return { key, file, size, mimetype, extension, cached: false, references: 1 };
        }

        return this.withMutation(async () => {
            await mkdir(this.directory, { recursive: true });
            await this.makeRoom(size);
            if (this.totalBytes + size > this.maxBytes) {
                return { key, file, size, mimetype, extension, cached: false, references: 1 };
            }

            const filename = createHash('sha256').update(key).digest('hex');
            const cachedFile = join(this.directory, `${filename}.${extension}`);
            await rename(file, cachedFile);

            const entry: CachedAudio = {
                key,
                file: cachedFile,
                size,
                mimetype,
                extension,
                cached: true,
                references: 1
            };
            this.entries.set(key, entry);
            this.totalBytes += size;
            return entry;
        });
    }

    async release(entry: CachedAudio): Promise<void> {
        entry.references = Math.max(0, entry.references - 1);
        if (!entry.cached && entry.references === 0) {
            await unlink(entry.file).catch(error => {
                if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
            });
        }
    }

    private async makeRoom(incomingBytes: number): Promise<void> {
        while (this.totalBytes + incomingBytes > this.maxBytes) {
            const oldestAvailable = [...this.entries.values()].find(entry => entry.references === 0);
            if (!oldestAvailable) return;
            await this.remove(oldestAvailable);
        }
    }

    private async withMutation<T>(operation: () => Promise<T>): Promise<T> {
        const previous = this.mutation;
        let release!: () => void;
        this.mutation = new Promise(resolve => {
            release = resolve;
        });
        await previous;
        try {
            return await operation();
        } finally {
            release();
        }
    }

    private async remove(entry: CachedAudio): Promise<void> {
        if (this.entries.get(entry.key) !== entry || entry.references > 0) return;
        this.entries.delete(entry.key);
        this.totalBytes = Math.max(0, this.totalBytes - entry.size);
        await unlink(entry.file).catch(error => {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        });
    }
}

export const playAudioCache = new PlayAudioCache();
