import { watchFile, unwatchFile } from 'fs';
import { fileURLToPath } from 'url';

global.owner = '573002047987';
global.nmcreador = '𝞯𝞯🪷 𝐀𝐁𝐑𝐀𝐇𝐀𝐍-𝐌 ˙';
global.namebot = '𖫨𖫨🪷  𝐘𝐀𝐄 𝐌𝐈𝐊𝐔 𝗕𝗢𝗧˙ᰨᰍ';
global.prefix = ['.', '#'];
global.banner = 'https://files.catbox.moe/zm2b0f.mp4';
global.icono = 'https://raw.githubusercontent.com/IrokzDal/data/main/1789776770221.jpeg';
global.canvasApi = process.env.CANVAS_API_URL || 'https://bigfrog.giize.com';
global.canvasKey = process.env.CANVAS_API_KEY || '';
global.api = '';
global.key = 'proyectsV2';
global.rcanal = '120363427270057983@newsletter';


const file = fileURLToPath(import.meta.url);

watchFile(file, () => {
    unwatchFile(file);
    import(`${file}?update=${Date.now()}`);
});
