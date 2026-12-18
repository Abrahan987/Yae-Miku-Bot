import fs, { promises as fsPromises } from 'fs';
import path, { join, dirname } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { createHash } from 'node:crypto';

const __dirname = dirname(fileURLToPath(import.meta.url));

type PluginData = {
    commands: string[];
    category: string;
    description: string;
};

type PluginEntry = {
    hash: string;
    handler: Function | null;
    commands: string[];
    menu: Map<string, PluginData>;
};

export const commandMap = new Map<string, Function>();
export const pluginData = new Map<string, PluginData>();

let loaded = new Map<string, PluginEntry>();
const staged = new Map<string, PluginEntry>();

let pluginWatcher: fs.FSWatcher | undefined;
let activeLoad: Promise<void> | undefined;
let reloadRequested = false;
let revision = 0;
let lastConflicts = '';

export async function loadPlugins(dir = '../plugins') {
    if (activeLoad) {
        reloadRequested = true;
        await activeLoad;
        return;
    }

    activeLoad = (async () => {
        do {
            reloadRequested = false;
            await loadPluginSnapshot(dir);
        } while (reloadRequested);
    })();

    try {
        await activeLoad;
    } finally {
        activeLoad = undefined;
    }
}

async function getAllFiles(directory: string): Promise<string[]> {
    const entries = await fsPromises.readdir(directory, {
        withFileTypes: true
    });

    const files = await Promise.all(
        entries.map(entry => {
            const file = join(directory, entry.name);

            return entry.isDirectory()
                ? getAllFiles(file)
                : Promise.resolve([file]);
        })
    );

    return files.flat();
}

async function getHash(file: string): Promise<string> {
    return createHash('sha256')
        .update(await fsPromises.readFile(file))
        .digest('hex');
}

async function readPlugin(file: string): Promise<PluginEntry> {
    const hash = await getHash(file);
    const previous = loaded.get(file);

    if (previous?.hash === hash) {
        return previous;
    }

    const candidate = staged.get(file);

    if (candidate?.hash === hash) {
        return candidate;
    }

    const fileUrl = pathToFileURL(file).href;

    const mod = await import(
        `${fileUrl}?update=${++revision}`
    );

    if (await getHash(file) !== hash) {
        throw new Error('El plugin cambió durante la carga.');
    }

    const handler: any =
        mod.default?.default ||
        mod.default ||
        mod.run;

    const menu = new Map<string, PluginData>();

    const entry: PluginEntry = {
        hash,
        handler: null,
        commands: [],
        menu
    };

    if (typeof handler === 'function') {
        const cmds =
            mod.command ||
            mod.cmd ||
            mod.alias ||
            mod.default?.command ||
            [];

        const list = Array.isArray(cmds)
            ? cmds
            : [cmds];

        const commands = list
            .filter(Boolean)
            .map((cmd: any) => String(cmd).toLowerCase());

        const category = String(
            mod.category ||
            mod.default?.category ||
            'misc'
        ).toLowerCase();

        const description = String(
            mod.description ||
            mod.desc ||
            mod.default?.description ||
            'Sin descripción'
        );

        handler.plugin = {
            admin: Boolean(
                mod.admin ??
                mod.default?.admin
            ),

            botAdmin: Boolean(
                mod.botAdmin ??
                mod.botadmin ??
                mod.default?.botAdmin ??
                mod.default?.botadmin
            ),

            owner: Boolean(
                mod.owner ??
                mod.isOwner ??
                mod.default?.owner ??
                mod.default?.isOwner
            ),

            needsGroupMetadata:
                mod.needsGroupMetadata !== false
        };

        entry.handler = handler;
        entry.commands = commands;

        if (Array.isArray(mod.menu) && mod.menu.length) {
            mod.menu.forEach((item: any, i: number) => {
                const entryCmds = (item.command || [])
                    .filter(Boolean)
                    .map((cmd: any) =>
                        String(cmd).toLowerCase()
                    );

                if (!entryCmds.length) return;

                menu.set(`${file}#${i}`, {
                    commands: entryCmds,
                    category,
                    description: String(
                        item.description || description
                    )
                });
            });

        } else if (commands.length) {
            menu.set(file, {
                commands,
                category,
                description
            });
        }
    }

    staged.set(file, entry);

    return entry;
}

async function loadPluginSnapshot(dir: string): Promise<void> {
    const cmdDir = path.resolve(__dirname, dir);

    if (!fs.existsSync(cmdDir)) return;

    try {
        const files = (await getAllFiles(cmdDir))
            .sort()
            .filter(file =>
                (
                    file.endsWith('.ts') ||
                    file.endsWith('.js')
                ) &&
                !file.endsWith('.d.ts')
            );

        const fileSet = new Set(files);

        for (const file of staged.keys()) {
            if (!fileSet.has(file)) {
                staged.delete(file);
            }
        }

        const results = await Promise.allSettled(
            files.map(readPlugin)
        );

        let failed = false;

        const nextLoaded = new Map<string, PluginEntry>();

        results.forEach((result, i) => {
            if (result.status === 'fulfilled') {
                nextLoaded.set(files[i], result.value);

            } else {
                failed = true;

                console.error(
                    '\x1b[38;2;255;182;218m[ PLUGIN ] Error:\x1b[0m',
                    files[i],
                    result.reason
                );
            }
        });

        if (failed) {
            console.error(
                '\x1b[38;2;255;182;218m[ PLUGIN ] Se conserva la última carga válida.\x1b[0m'
            );

            return;
        }

        const nextCommands = new Map<string, Function>();
        const nextMenu = new Map<string, PluginData>();
        const owners = new Map<string, string>();
        const conflicts: string[] = [];

        for (const [file, entry] of nextLoaded) {
            if (entry.handler) {
                for (const cmd of new Set(entry.commands)) {
                    const previous = owners.get(cmd);

                    if (previous) {
                        conflicts.push(
                            `${cmd}: ${path.relative(cmdDir, previous)} -> ${path.relative(cmdDir, file)}`
                        );
                    }

                    owners.set(cmd, file);
                    nextCommands.set(cmd, entry.handler);
                }
            }

            for (const [key, data] of entry.menu) {
                nextMenu.set(key, data);
            }
        }

        const conflictText = conflicts.join('\n');

        if (conflictText !== lastConflicts) {
            if (conflictText) {
                console.warn(
                    '[ PLUGIN ] Alias duplicados (último archivo en orden alfabético activo):\n' +
                    conflictText
                );
            }

            lastConflicts = conflictText;
        }

        const changed = [...nextLoaded].filter(
            ([file, entry]) => loaded.get(file) !== entry
        ).length;

        const removed = [...loaded.keys()].filter(
            file => !nextLoaded.has(file)
        ).length;

        commandMap.clear();
        pluginData.clear();

        for (const [cmd, handler] of nextCommands) {
            commandMap.set(cmd, handler);
        }

        for (const [key, data] of nextMenu) {
            pluginData.set(key, data);
        }

        loaded = nextLoaded;

        staged.clear();

        if (changed || removed) {
            console.log(
                `[ PLUGIN ] ${changed} cargados/actualizados, ${removed} eliminados, ${commandMap.size} comandos.`
            );
        }

    } catch (error) {
        console.error(
            '\x1b[38;2;255;182;218m[ ERROR ] Error al cargar plugins:\x1b[0m',
            error
        );
    }
}

export function watchPlugins(dir = '../plugins') {
    const pluginsPath = path.resolve(__dirname, dir);

    if (!fs.existsSync(pluginsPath) || pluginWatcher) {
        return;
    }

    let timer: NodeJS.Timeout;

    pluginWatcher = fs.watch(
        pluginsPath,
        { recursive: true },
        (_, filename) => {
            if (
                !filename ||
                filename.endsWith('.ts') ||
                filename.endsWith('.js')
            ) {
                clearTimeout(timer);

                timer = setTimeout(() => {
                    loadPlugins(dir).catch(() => {});
                }, 300);
            }
        }
    );
}