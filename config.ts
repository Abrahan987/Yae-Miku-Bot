import { watchFile, unwatchFile } from 'fs';
import { fileURLToPath } from 'url';

global.owner = '573164284907';
global.nmcreador = 'ꨄ︎ ꧁༺ 𝓐𝓷𝔂𝓲 𝓔𝓵𝓲𝓽𝓮 ༻꧂ ˙';
global.namebot = '୨୧ 𝑴𝒂𝒓𝒊𝒏 𝑲𝒊𝒕𝒂𝒈𝒂𝒘𝒂 ୨୧˙';
global.prefix = ['.', '#'];
global.banner = 'https://files.catbox.moe/zm2b0f.mp4';
global.icono = 'https://raw.githubusercontent.com/IrokzDal/data/main/1789776770221.jpeg';
global.api = '';
global.key = 'proyectsV2';
global.rcanal = '120363427270057983@newsletter';


const file = fileURLToPath(import.meta.url);

watchFile(file, () => {
    unwatchFile(file);
    import(`${file}?update=${Date.now()}`);
});
