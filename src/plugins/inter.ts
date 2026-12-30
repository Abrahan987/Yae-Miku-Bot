
import { createMentions } from '../lib/simple.ts';
import { getSetting } from '../lib/database.ts';
import axios from 'axios';

const API_KEY = 'proyectsV2';
const MAIN_URL = 'https://api.stephany.shop/anime/interaction';
const BACKUP_URL = 'https://api.stellarwa.xyz/sfw/interaction';
const NSFW_URL = 'https://api.stephany.shop/anime/nsfw-interaction';
const NSFW_BACKUP_URL = 'https://api.stellarwa.xyz/nsfw/interaction';

const DEBUG = false;

async function download(url: string, params?: Record<string, string>): Promise<Buffer> {
  const response = await axios.get(url, {
    params,
    responseType: 'arraybuffer',
    timeout: 20000
  });

  const buffer: Buffer = Buffer.from(response.data);
  const type = String(response.headers?.['content-type'] || '');

  if (type.includes('application/json')) {
    const json = JSON.parse(buffer.toString('utf-8'));

    if (json?.status === false) {
      throw new Error(json?.error || json?.message || 'La API rechazó la petición');
    }

    const link =
      json?.result?.url ||
      json?.result?.media ||
      json?.result?.gif ||
      json?.url ||
      json?.result;

    if (typeof link !== 'string') throw new Error('La API no devolvió un enlace');

    return download(link);
  }

  if (!buffer.length) throw new Error('Archivo vacío');
  if (buffer.toString('ascii', 4, 8) !== 'ftyp') {
    throw new Error(`No es un MP4 (${type})`);
  }

  return buffer;
}

const symbols = [
  '(⁠◠⁠‿⁠◕⁠)',
  '˃͈◡˂͈',
  '૮(˶ᵔᕙᵔ˶)ა',
  '(づ｡◕‿‿◕｡)づ',
  '(✿◡‿◡)',
  '(꒪⌓꒪)',
  '(✿✪‿✪｡)',
  '(*≧ω≦)',
  '(✧ω◕)'
];

function getRandomSymbol() {
  return symbols[Math.floor(Math.random() * symbols.length)];
}

const STEPHANY_NSFW_OK = new Set([
  'anal', 'fuck', 'blowjob', 'deepthroat', 'handjob', 'boobjob', 'footjob',
  'creampie', 'cumshot', 'cum', 'orgy', 'grope', 'spank', 'undress', 'yuri', 'yaoi'
]);

const NSFW_ACTIONS = new Set([
  'anal', 'fuck', 'blowjob', 'deepthroat', 'handjob', 'boobjob', 'thighjob',
  'footjob', 'creampie', 'cumshot', 'cum', 'cummouth', 'squirting', 'fap',
  'orgy', 'bukkake', 'yuri', 'yaoi', 'sixnine', 'suckboobs', 'lickpussy',
  'lickdick', 'lickass', 'fingering', 'facesitting', 'futanari', 'pegging',
  'bondage', 'grope', 'spank', 'undress', 'grabboobs', 'impregnate'
]);

const TYPE_MAP: Record<string, string> = {
  cheer: 'celebrate',
  congrats: 'celebrate',
  gift: 'sharefood',
  flowers: 'love',
  rose: 'love',
  chocolate: 'sharefood',
  tea: 'coffee',
  cheers: 'coffee',
  support: 'comfort',
  encourage: 'comfort',
  motivate: 'comfort',
  help: 'comfort',
  reassure: 'comfort',
  calm: 'comfort',
  heal: 'comfort',
  nurse: 'comfort',
  defend: 'protect',
  save: 'protect',
  rescue: 'protect',
  massage: 'pat',
  brush: 'pat',
  comb: 'pat',
  pathead: 'pat',
  patback: 'pat',
  patcheek: 'pat',
  touch: 'pat',
  touchface: 'pat',
  touchhair: 'pat',
  wake: 'boop',
  nose: 'boop',
  goodmorning: 'wave',
  goodnight: 'sleep',
  dream: 'sleep',
  nightmare: 'scared',
  prank: 'tease',
  joke: 'laugh',
  funny: 'laugh',
  envy: 'jealous',
  romantic: 'love',
  married: 'love',
  wedding: 'celebrate',
  proposal: 'love',
  engagement: 'love',
  forehead: 'kisshead',
  nuzzle: 'snuggle',
  touchhand: 'handhold',
  look: 'stare',
  watch: 'stare',
  admire: 'stare',
  gaze: 'stare',
  flirt: 'seduce',
  special: 'love',
  random: 'pose'
};

async function nsfwBlockReason(chatId: string): Promise<string | null> {
  if (!chatId.endsWith('@g.us')) {
    return '⚠︎ Las interacciones NSFW solo funcionan en grupos.';
  }

  const antiporno = await getSetting(`antiporno:${chatId}`);
  if (String(antiporno) === '1') {
    return '⚠︎ El *antiporno* está activo en este grupo. Desactívalo con *.antiporno off* para usar NSFW.';
  }

  const nsfw = await getSetting(`nsfw:${chatId}`);
  if (String(nsfw) !== '1') {
    return '🔞 El *NSFW* está desactivado en este grupo. Actívalo con *.nsfw on*.';
  }

  return null;
}

const captions: Record<string, (from: string, to: string) => string> = {
  kiss: (from, to) => from === to ? 'se manda un beso al aire.' : 'le da un beso a',
  hug: (from, to) => from === to ? 'se abraza a sí mismo.' : 'abraza a',
  pat: (from, to) => from === to ? 'se acaricia la cabeza.' : 'acaricia la cabeza de',
  slap: (from, to) => from === to ? 'se dio una bofetada a sí mismo.' : 'le dio una bofetada a',
  cuddle: (from, to) => from === to ? 'se acurruca solo.' : 'se acurruca con',
  tickle: (from, to) => from === to ? 'se hace cosquillas a sí mismo.' : 'le hace cosquillas a',
  punch: (from, to) => from === to ? 'se dio un puñetazo a sí mismo.' : 'le dio un puñetazo a',
  bite: (from, to) => from === to ? 'se mordió a sí mismo.' : 'muerde a',
  dance: (from, to) => from === to ? 'está bailando solo.' : 'baila con',
  angry: (from, to) => from === to ? 'está muy enojado.' : 'está enojado con',
  bored: (from, to) => from === to ? 'está muy aburrido.' : 'está aburrido de',
  cry: (from, to) => from === to ? 'está llorando.' : 'está llorando por',
  happy: (from, to) => from === to ? 'está muy feliz.' : 'está feliz con',
  sad: (from, to) => from === to ? 'está triste.' : 'está triste por',
  scared: (from, to) => from === to ? 'tiene miedo.' : 'tiene miedo de',
  smile: (from, to) => from === to ? 'está sonriendo.' : 'le sonrió a',
  wink: (from, to) => from === to ? 'le guiñó un ojo al espejo.' : 'le guiñó un ojo a',
  blush: (from, to) => from === to ? 'se sonrojó.' : 'se sonrojó por',
  laugh: (from, to) => from === to ? 'se está riendo.' : 'se está burlando de',
  think: (from, to) => from === to ? 'está pensando.' : 'no puede dejar de pensar en',
  walk: (from, to) => from === to ? 'salió a caminar en soledad.' : 'decidió dar un paseo con',
  run: (from, to) => from === to ? 'está corriendo por su vida.' : 'está corriendo con',
  eat: (from, to) => from === to ? 'está comiendo algo delicioso.' : 'está comiendo con',
  sleep: (from, to) => from === to ? 'está durmiendo plácidamente.' : 'está durmiendo con',
  pout: (from, to) => from === to ? 'está haciendo pucheros.' : 'le está haciendo pucheros a',
  highfive: (from, to) => from === to ? 'se chocó los cinco con el espejo.' : 'chocó los cinco con',
  handhold: (from, to) => from === to ? 'se toma la mano a sí mismo.' : 'le toma la mano a',
  wave: (from, to) => from === to ? 'se saludó a sí mismo en el espejo.' : 'está saludando a',
  clap: (from, to) => from === to ? 'está aplaudiendo por algo.' : 'está aplaudiendo a',
  cringe: (from, to) => from === to ? 'siente cringe.' : 'siente cringe por',
  bonk: (from, to) => from === to ? 'se dio un bonk a sí mismo.' : 'le dio un bonk a',
  lick: (from, to) => from === to ? 'se lamió por curiosidad.' : 'lamió a',
  kill: (from, to) => from === to ? 'se autoeliminó en modo dramático.' : 'asesinó a',
  bath: (from, to) => from === to ? 'se está bañando.' : 'se está bañando con',
  bleh: (from, to) => from === to ? 'saca la lengua.' : 'le saca la lengua a',
  coffee: (from, to) => from === to ? 'está tomando café.' : 'toma café con',
  drunk: (from, to) => from === to ? 'se pasó de copas.' : 'se emborrachó con',
  jump: (from, to) => from === to ? 'está saltando.' : 'salta con',
  kisscheek: (from, to) => from === to ? 'manda un besito al aire.' : 'le da un beso en la mejilla a',
  love: (from, to) => from === to ? 'se quiere mucho.' : 'siente amor por',
  nope: (from, to) => from === to ? 'dice que no.' : 'le dice que no a',
  push: (from, to) => from === to ? 'se tropezó solo.' : 'empuja a',
  seduce: (from, to) => from === to ? 'se pone coqueto.' : 'le coquetea a',
  shy: (from, to) => from === to ? 'se puso tímido.' : 'se pone tímido con',
  smoke: (from, to) => from === to ? 'está fumando.' : 'está fumando con',
  spit: (from, to) => from === to ? 'escupe al suelo.' : 'escupe a',
  step: (from, to) => from === to ? 'da un pisotón.' : 'pisa a',
  blowkiss: (from, to) => from === to ? 'lanza un beso al aire.' : 'le lanza un beso a',
  call: (from, to) => from === to ? 'finge una llamada.' : 'está llamando a',
  cold: (from, to) => from === to ? 'tiene frío.' : 'pasa frío con',
  comfort: (from, to) => from === to ? 'se consuela solo.' : 'consuela a',
  curious: (from, to) => from === to ? 'siente curiosidad.' : 'mira con curiosidad a',
  dramatic: (from, to) => from === to ? 'hace un drama.' : 'le hace un drama a',
  draw: (from, to) => from === to ? 'está dibujando.' : 'está dibujando a',
  gaming: (from, to) => from === to ? 'está jugando.' : 'está jugando con',
  heat: (from, to) => from === to ? 'tiene calor.' : 'pasa calor con',
  peek: (from, to) => from === to ? 'está espiando.' : 'espía a',
  poke: (from, to) => from === to ? 'se pica la mejilla.' : 'le da un toque a',
  scream: (from, to) => from === to ? 'está gritando.' : 'le grita a',
  sing: (from, to) => from === to ? 'está cantando.' : 'le canta a',
  smug: (from, to) => from === to ? 'presume.' : 'presume ante',
  sniff: (from, to) => from === to ? 'olfatea el aire.' : 'olfatea a',
  snuggle: (from, to) => from === to ? 'se acurruca solo.' : 'se acurruca junto a',
  stare: (from, to) => from === to ? 'mira fijamente a la nada.' : 'mira fijamente a',
  talk: (from, to) => from === to ? 'habla solo.' : 'habla con',
  thinkhard: (from, to) => from === to ? 'está pensando muy fuerte.' : 'piensa mucho en',
  trip: (from, to) => from === to ? 'se tropezó.' : 'le mete el pie a',
  yawn: (from, to) => from === to ? 'está bostezando.' : 'bosteza junto a',

  bully: (from, to) => from === to ? 'se molesta a sí mismo.' : 'molesta a',
  study: (from, to) => from === to ? 'está estudiando.' : 'estudia con',
  sneeze: (from, to) => from === to ? 'estornuda.' : 'estornuda por',
  sick: (from, to) => from === to ? 'está enfermo.' : 'se enfermó por',
  scrub: (from, to) => from === to ? 'se restriega.' : 'restriega a',
  kisshead: (from, to) => from === to ? 'se besa la cabeza.' : 'besa la cabeza de',
  kicked: (from, to) => from === to ? 'sale volando de una patada.' : 'le da una patada a',
  facepalm: (from, to) => from === to ? 'hace facepalm.' : 'hace facepalm por',
  cook: (from, to) => from === to ? 'está cocinando.' : 'cocina para',
  boop: (from, to) => from === to ? 'se toca la nariz.' : 'le hace boop en la nariz a',
  fistbump: (from, to) => from === to ? 'choca su puño con el aire.' : 'choca el puño con',
  piggyback: (from, to) => from === to ? 'se sube a su propia espalda.' : 'lleva a caballito a',
  sharefood: (from, to) => from === to ? 'comparte su comida.' : 'comparte comida con',
  scold: (from, to) => from === to ? 'se regaña.' : 'regaña a',
  tease: (from, to) => from === to ? 'bromea.' : 'molesta juguetonamente a',
  salute: (from, to) => from === to ? 'hace un saludo militar.' : 'le hace un saludo militar a',
  bow: (from, to) => from === to ? 'hace una reverencia.' : 'le hace una reverencia a',
  spin: (from, to) => from === to ? 'gira de emoción.' : 'gira de emoción con',
  pose: (from, to) => from === to ? 'hace una pose.' : 'posa con',
  flex: (from, to) => from === to ? 'presume músculos.' : 'presume músculos ante',
  apologize: (from, to) => from === to ? 'pide perdón.' : 'le pide perdón a',
  pillowfight: (from, to) => from === to ? 'golpea una almohada.' : 'tiene una guerra de almohadas con',
  tiptoe: (from, to) => from === to ? 'camina de puntillas.' : 'camina de puntillas con',
  picnic: (from, to) => from === to ? 'hace un picnic.' : 'hace un picnic con',

  cheer: (from, to) => from === to ? 'se anima a sí mismo.' : 'anima a',
  celebrate: (from, to) => from === to ? 'está celebrando.' : 'celebra junto a',
  congrats: (from, to) => from === to ? 'se felicita.' : 'felicita a',
  gift: (from, to) => from === to ? 'se da un regalo.' : 'le da un regalo a',
  flowers: (from, to) => from === to ? 'se regala flores.' : 'le regala flores a',
  rose: (from, to) => from === to ? 'se regala una rosa.' : 'le regala una rosa a',
  chocolate: (from, to) => from === to ? 'se regala chocolate.' : 'le regala chocolate a',
  tea: (from, to) => from === to ? 'prepara té.' : 'le prepara té a',
  cheers: (from, to) => from === to ? 'hace un brindis.' : 'brinda con',
  support: (from, to) => from === to ? 'se apoya a sí mismo.' : 'apoya a',
  encourage: (from, to) => from === to ? 'se anima a sí mismo.' : 'anima a',
  motivate: (from, to) => from === to ? 'se motiva.' : 'motiva a',
  help: (from, to) => from === to ? 'se ayuda.' : 'ayuda a',
  reassure: (from, to) => from === to ? 'se tranquiliza.' : 'tranquiliza a',
  calm: (from, to) => from === to ? 'se calma.' : 'calma a',
  protect: (from, to) => from === to ? 'se protege.' : 'protege a',
  defend: (from, to) => from === to ? 'se defiende.' : 'defiende a',
  save: (from, to) => from === to ? 'se salva dramáticamente.' : 'salva a',
  rescue: (from, to) => from === to ? 'se rescata.' : 'rescata a',
  heal: (from, to) => from === to ? 'se cura.' : 'cura a',
  nurse: (from, to) => from === to ? 'se cuida.' : 'cuida a',
  massage: (from, to) => from === to ? 'se da un masaje.' : 'da un masaje a',
  brush: (from, to) => from === to ? 'se cepilla.' : 'cepilla a',
  comb: (from, to) => from === to ? 'se peina.' : 'peina a',
  wake: (from, to) => from === to ? 'se despierta.' : 'despierta a',
  goodmorning: (from, to) => from === to ? 'se da los buenos días.' : 'le da los buenos días a',
  goodnight: (from, to) => from === to ? 'se da las buenas noches.' : 'le da las buenas noches a',
  dream: (from, to) => from === to ? 'está soñando.' : 'sueña con',
  nightmare: (from, to) => from === to ? 'tiene una pesadilla.' : 'tiene una pesadilla con',
  prank: (from, to) => from === to ? 'se hace una broma.' : 'le hace una broma a',
  joke: (from, to) => from === to ? 'cuenta un chiste.' : 'bromea con',
  funny: (from, to) => from === to ? 'intenta hacerse reír.' : 'hace reír a',
  jealous: (from, to) => from === to ? 'se pone celoso.' : 'se pone celoso de',
  envy: (from, to) => from === to ? 'se tiene envidia.' : 'envidia a',
  romantic: (from, to) => from === to ? 'tiene un momento romántico.' : 'tiene un momento romántico con',
  married: (from, to) => from === to ? 'imagina una boda.' : 'se casa con',
  wedding: (from, to) => from === to ? 'celebra una boda.' : 'celebra una boda con',
  proposal: (from, to) => from === to ? 'hace una propuesta.' : 'le propone matrimonio a',
  engagement: (from, to) => from === to ? 'se compromete.' : 'se compromete con',
  forehead: (from, to) => from === to ? 'apoya su frente contra el espejo.' : 'apoya su frente contra la de',
  nose: (from, to) => from === to ? 'toca su nariz.' : 'toca la nariz de',
  nuzzle: (from, to) => from === to ? 'frota su nariz.' : 'frota su nariz con la de',
  pathead: (from, to) => from === to ? 'se acaricia la cabeza.' : 'acaricia la cabeza de',
  patback: (from, to) => from === to ? 'se acaricia la espalda.' : 'acaricia la espalda de',
  patcheek: (from, to) => from === to ? 'se acaricia la mejilla.' : 'acaricia la mejilla de',
  touch: (from, to) => from === to ? 'se toca.' : 'toca a',
  touchhand: (from, to) => from === to ? 'se toca la mano.' : 'toca la mano de',
  touchface: (from, to) => from === to ? 'se toca la cara.' : 'toca la cara de',
  touchhair: (from, to) => from === to ? 'se toca el cabello.' : 'toca el cabello de',
  look: (from, to) => from === to ? 'se mira.' : 'mira a',
  watch: (from, to) => from === to ? 'se observa.' : 'observa a',
  admire: (from, to) => from === to ? 'se admira.' : 'admira a',
  gaze: (from, to) => from === to ? 'contempla el paisaje.' : 'contempla a',
  flirt: (from, to) => from === to ? 'se pone coqueto.' : 'coquetea con',
  special: (from, to) => from === to ? 'tiene un momento especial.' : 'comparte un momento especial con',
  random: (from, to) => from === to ? 'hace algo aleatorio.' : 'hace algo aleatorio con',

  anal: (from, to) => from === to ? 'se lo hace solo.' : 'se lo hace a',
  fuck: (from, to) => from === to ? 'se la pasa solo.' : 'se folla a',
  blowjob: (from, to) => from === to ? 'se la chupa a sí mismo.' : 'le hace un oral a',
  deepthroat: (from, to) => from === to ? 'practica garganta profunda.' : 'le hace garganta profunda a',
  handjob: (from, to) => from === to ? 'se la masturba.' : 'le hace una paja a',
  boobjob: (from, to) => from === to ? 'se la pone entre las tetas.' : 'le hace una rusa a',
  thighjob: (from, to) => from === to ? 'se la aprieta entre los muslos.' : 'le hace una cubana con los muslos a',
  footjob: (from, to) => from === to ? 'se la trabaja con los pies.' : 'le hace una paja con los pies a',
  creampie: (from, to) => from === to ? 'termina dentro de sí mismo.' : 'termina dentro de',
  cumshot: (from, to) => from === to ? 'se viene.' : 'acaba sobre',
  cum: (from, to) => from === to ? 'acaba.' : 'acaba en',
  cummouth: (from, to) => from === to ? 'se lo acaba en la boca.' : 'termina en la boca de',
  squirting: (from, to) => from === to ? 'se corre a chorros.' : 'se corre encima de',
  fap: (from, to) => from === to ? 'se masturba.' : 'se masturba pensando en',
  orgy: (from, to) => from === to ? 'imagina una orgía.' : 'hace una orgía con',
  bukkake: (from, to) => from === to ? 'se hace un bukkake.' : 'le hace un bukkake a',
  yuri: (from, to) => from === to ? 'se imagina un yuri.' : 'tiene un yuri con',
  yaoi: (from, to) => from === to ? 'se imagina un yaoi.' : 'tiene un yaoi con',
  sixnine: (from, to) => from === to ? 'se hace un 69.' : 'hace un 69 con',
  suckboobs: (from, to) => from === to ? 'se chupa las tetas.' : 'le chupa las tetas a',
  lickpussy: (from, to) => from === to ? 'se lame.' : 'le lame el coño a',
  lickdick: (from, to) => from === to ? 'se lame la verga.' : 'le lame la verga a',
  lickass: (from, to) => from === to ? 'se lame el culo.' : 'le lame el culo a',
  fingering: (from, to) => from === to ? 'se mete los dedos.' : 'le mete los dedos a',
  facesitting: (from, to) => from === to ? 'se sienta en una cara imaginaria.' : 'se sienta en la cara de',
  futanari: (from, to) => from === to ? 'se pone en modo futanari.' : 'tiene un momento futanari con',
  pegging: (from, to) => from === to ? 'se hace pegging.' : 'le hace pegging a',
  bondage: (from, to) => from === to ? 'se ata solo.' : 'amarra a',
  grope: (from, to) => from === to ? 'se toca.' : 'manosea a',
  spank: (from, to) => from === to ? 'se da una nalgada.' : 'le da una nalgada a',
  undress: (from, to) => from === to ? 'se desviste.' : 'desviste a',
  grabboobs: (from, to) => from === to ? 'se agarra las tetas.' : 'le agarra las tetas a',
  impregnate: (from, to) => from === to ? 'se deja embarazar.' : 'deja embarazada a'
};

const descriptions: Record<string, string> = {
  kiss: 'Dale un beso a alguien.',
  hug: 'Abraza a alguien.',
  pat: 'Acaricia la cabeza de alguien.',
  slap: 'Dale una bofetada a alguien.',
  cuddle: 'Acurrúcate con alguien.',
  tickle: 'Hazle cosquillas a alguien.',
  punch: 'Dale un puñetazo a alguien.',
  bite: 'Muerde a alguien.',
  dance: 'Baila con alguien.',
  angry: 'Muestra tu enojo.',
  bored: 'Muestra tu aburrimiento.',
  cry: 'Llora por alguien.',
  happy: 'Muestra tu felicidad.',
  sad: 'Muestra tu tristeza.',
  scared: 'Muestra tu miedo.',
  smile: 'Sonríele a alguien.',
  wink: 'Guíñale un ojo a alguien.',
  blush: 'Sonrójate.',
  laugh: 'Ríete de alguien.',
  think: 'Piensa en alguien.',
  walk: 'Pasea con alguien.',
  run: 'Corre con alguien.',
  eat: 'Come con alguien.',
  sleep: 'Duerme con alguien.',
  pout: 'Haz pucheros.',
  highfive: 'Choca los cinco con alguien.',
  handhold: 'Toma la mano de alguien.',
  wave: 'Saluda a alguien.',
  clap: 'Aplaude a alguien.',
  cringe: 'Siente cringe por alguien.',
  bonk: 'Dale un bonk a alguien.',
  lick: 'Lame a alguien.',
  kill: 'Asesina a alguien (broma).',
  bath: 'Toma un baño.',
  bleh: 'Saca la lengua.',
  coffee: 'Toma un café.',
  drunk: 'Actúa como ebrio.',
  jump: 'Salta.',
  kisscheek: 'Da un beso en la mejilla.',
  love: 'Muestra tu amor.',
  nope: 'Di que no.',
  push: 'Empuja a alguien.',
  seduce: 'Coquetea con alguien.',
  shy: 'Muestra tu timidez.',
  smoke: 'Fuma.',
  spit: 'Escupe a alguien.',
  step: 'Pisa a alguien.',
  blowkiss: 'Lanza un beso.',
  call: 'Haz una llamada.',
  cold: 'Muestra que tienes frío.',
  comfort: 'Consuela a alguien.',
  curious: 'Muestra curiosidad.',
  dramatic: 'Ponte dramático.',
  draw: 'Dibuja.',
  gaming: 'Juega videojuegos.',
  heat: 'Muestra que tienes calor.',
  peek: 'Espía a alguien.',
  poke: 'Da un toque a alguien.',
  scream: 'Grita.',
  sing: 'Canta.',
  smug: 'Presume.',
  sniff: 'Olfatea.',
  snuggle: 'Acurrúcate.',
  stare: 'Mira fijamente.',
  talk: 'Habla con alguien.',
  thinkhard: 'Piensa intensamente.',
  trip: 'Tropieza.',
  yawn: 'Bosteza.',
  bully: 'Molesta a alguien en broma.',
  study: 'Estudia con alguien.',
  sneeze: 'Estornuda.',
  sick: 'Muestra que estás enfermo.',
  scrub: 'Restriega a alguien.',
  kisshead: 'Besa la cabeza de alguien.',
  kicked: 'Dale una patada a alguien.',
  facepalm: 'Haz facepalm por alguien.',
  cook: 'Cocina para alguien.',
  boop: 'Hazle boop en la nariz a alguien.',
  fistbump: 'Choca el puño con alguien.',
  piggyback: 'Lleva a alguien a caballito.',
  sharefood: 'Comparte comida con alguien.',
  scold: 'Regaña a alguien.',
  tease: 'Molesta juguetonamente a alguien.',
  salute: 'Hazle un saludo militar a alguien.',
  bow: 'Hazle una reverencia a alguien.',
  spin: 'Gira de emoción con alguien.',
  pose: 'Haz una pose con alguien.',
  flex: 'Presume músculos ante alguien.',
  apologize: 'Pídele perdón a alguien.',
  pillowfight: 'Guerra de almohadas con alguien.',
  tiptoe: 'Camina de puntillas con alguien.',
  picnic: 'Haz un picnic con alguien.',
  cheer: 'Anima a alguien.',
  celebrate: 'Celebra con alguien.',
  congrats: 'Felicita a alguien.',
  gift: 'Dale un regalo a alguien.',
  flowers: 'Regala flores.',
  rose: 'Regala una rosa.',
  chocolate: 'Regala chocolate.',
  tea: 'Toma té con alguien.',
  cheers: 'Brinda con alguien.',
  support: 'Apoya a alguien.',
  encourage: 'Anima a alguien.',
  motivate: 'Motiva a alguien.',
  help: 'Ayuda a alguien.',
  reassure: 'Tranquiliza a alguien.',
  calm: 'Calma a alguien.',
  protect: 'Protege a alguien.',
  defend: 'Defiende a alguien.',
  save: 'Salva a alguien.',
  rescue: 'Rescata a alguien.',
  heal: 'Cura a alguien.',
  nurse: 'Cuida a alguien.',
  massage: 'Da un masaje.',
  brush: 'Cepilla a alguien.',
  comb: 'Peina a alguien.',
  wake: 'Despierta a alguien.',
  goodmorning: 'Da los buenos días.',
  goodnight: 'Da las buenas noches.',
  dream: 'Sueña con alguien.',
  nightmare: 'Tiene una pesadilla.',
  prank: 'Hazle una broma a alguien.',
  joke: 'Bromea con alguien.',
  funny: 'Haz reír a alguien.',
  jealous: 'Ponte celoso.',
  envy: 'Envidia a alguien.',
  romantic: 'Ten un momento romántico.',
  married: 'Cásate con alguien.',
  wedding: 'Celebra una boda.',
  proposal: 'Propón matrimonio.',
  engagement: 'Comprométete con alguien.',
  forehead: 'Apoya tu frente contra la de alguien.',
  nose: 'Toca la nariz de alguien.',
  nuzzle: 'Frota tu nariz con la de alguien.',
  pathead: 'Acaricia la cabeza.',
  patback: 'Acaricia la espalda.',
  patcheek: 'Acaricia la mejilla.',
  touch: 'Toca a alguien.',
  touchhand: 'Toca la mano.',
  touchface: 'Toca la cara.',
  touchhair: 'Toca el cabello.',
  look: 'Mira a alguien.',
  watch: 'Observa a alguien.',
  admire: 'Admira a alguien.',
  gaze: 'Contempla a alguien.',
  flirt: 'Coquetea con alguien.',
  special: 'Comparte un momento especial.',
  random: 'Haz algo aleatorio.',

  anal: 'Hazlo por detrás con alguien.',
  fuck: 'Folla a alguien.',
  blowjob: 'Hazle un oral a alguien.',
  deepthroat: 'Garganta profunda a alguien.',
  handjob: 'Hazle una paja a alguien.',
  boobjob: 'Hazle una rusa a alguien.',
  thighjob: 'Cubana con los muslos.',
  footjob: 'Paja con los pies.',
  creampie: 'Termina dentro de alguien.',
  cumshot: 'Acaba sobre alguien.',
  cum: 'Acaba en alguien.',
  cummouth: 'Termina en su boca.',
  squirting: 'Córrete encima de alguien.',
  fap: 'Mastúrbate pensando en alguien.',
  orgy: 'Haz una orgía con alguien.',
  bukkake: 'Hazle un bukkake a alguien.',
  yuri: 'Ten un yuri con alguien.',
  yaoi: 'Ten un yaoi con alguien.',
  sixnine: 'Haz un 69 con alguien.',
  suckboobs: 'Chúpale las tetas a alguien.',
  lickpussy: 'Lámele el coño a alguien.',
  lickdick: 'Lámele la verga a alguien.',
  lickass: 'Lámele el culo a alguien.',
  fingering: 'Métele los dedos a alguien.',
  facesitting: 'Siéntate en la cara de alguien.',
  futanari: 'Momento futanari con alguien.',
  pegging: 'Hazle pegging a alguien.',
  bondage: 'Amarra a alguien.',
  grope: 'Manosea a alguien.',
  spank: 'Dale una nalgada a alguien.',
  undress: 'Desviste a alguien.',
  grabboobs: 'Agárrale las tetas a alguien.',
  impregnate: 'Deja embarazada a alguien.'
};

const commandAliases: Record<string, string> = {
  muak: 'kiss',
  beso: 'kiss',
  abrazo: 'hug',
  caricia: 'pat',
  acurruca: 'cuddle',
  cosquillas: 'tickle',
  puñetazo: 'punch',
  morder: 'bite',
  bailar: 'dance',
  aburrido: 'bored',
  feliz: 'happy',
  triste: 'sad',
  correr: 'run',
  comer: 'eat',
  nom: 'eat',
  banar: 'bath',
  cafe: 'coffee',
  ebrio: 'drunk',
  saltar: 'jump',
  amor: 'love',
  empujar: 'push',
  timido: 'shy',
  fumar: 'smoke',
  escupir: 'spit',
  pisar: 'step',
  animar: 'cheer',
  celebrar: 'celebrate',
  felicitar: 'congrats',
  regalo: 'gift',
  flores: 'flowers',
  rosa: 'rose',
  chocolate: 'chocolate',
  té: 'tea',
  brindar: 'cheers',
  apoyar: 'support',
  ayudar: 'help',
  proteger: 'protect',
  defender: 'defend',
  salvar: 'save',
  rescatar: 'rescue',
  curar: 'heal',
  cuidar: 'nurse',
  masaje: 'massage',
  peinar: 'comb',
  despertar: 'wake',
  buenosdias: 'goodmorning',
  buenasnoches: 'goodnight',
  sonar: 'dream',
  pesadilla: 'nightmare',
  broma: 'prank',
  chiste: 'joke',
  celoso: 'jealous',
  envidia: 'envy',
  romantico: 'romantic',
  casarse: 'married',
  boda: 'wedding',
  propuesta: 'proposal',
  compromiso: 'engagement',
  frente: 'forehead',
  nariz: 'nose',
  acariciarcabeza: 'pathead',
  acariciaespalda: 'patback',
  acariciarmejilla: 'patcheek',
  tocar: 'touch',
  tocarcara: 'touchface',
  tocarcabello: 'touchhair',
  mirar: 'look',
  observar: 'watch',
  admirar: 'admire',
  coquetear: 'flirt',
  especial: 'special',
  estudiar: 'study',
  cocinar: 'cook',
  regañar: 'scold',
  molestia: 'bully',
  burla: 'tease',
  perdon: 'apologize',
  saludomilitar: 'salute',
  reverencia: 'bow',
  posar: 'pose',
  almohada: 'pillowfight',
  caballito: 'piggyback',
  compartir: 'sharefood',
  estornudar: 'sneeze',
  enfermo: 'sick',
  besocabeza: 'kisshead',
  patada: 'kicked',
  facepalm: 'facepalm',
  boop: 'boop',
  puño: 'fistbump',
  puntillas: 'tiptoe',
  flex: 'flex',
  girar: 'spin',

  sexo: 'fuck',
  sex: 'fuck',
  follar: 'fuck',
  missionary: 'fuck',
  doggy: 'fuck',
  cowgirl: 'fuck',
  mamada: 'blowjob',
  suck: 'blowjob',
  ahegao: 'blowjob',
  paja: 'handjob',
  rusa: 'boobjob',
  paizuri: 'boobjob',
  tittyfuck: 'boobjob',
  corrida: 'cumshot',
  correrse: 'cum',
  masturbacion: 'fap',
  masturbar: 'fap',
  orgia: 'orgy',
  trio: 'orgy',
  threesome: 'orgy',
  nalgada: 'spank',
  desnudar: 'undress',
  strip: 'undress',
  tetas: 'suckboobs',
  squirt: 'squirting',
  lesbian: 'yuri',
  hentai: 'yuri',
  lewd: 'grope',
  embarazar: 'impregnate',
  '69': 'sixnine'
};

export const command = [
  ...Object.keys(captions),
  ...Object.keys(commandAliases),
];

export const menu = Object.keys(captions).map((action) => ({
  command: [
    action,
    ...Object.entries(commandAliases)
      .filter(([, target]) => target === action)
      .map(([alias]) => alias),
  ],
  description: descriptions[action] || 'Realiza una acción anime.',
}));

export const category = 'diversión';
export const description = 'Realiza una acción/interacción anime.';
export const admin = false;
export const botAdmin = false;

type Source = { name: string; run: () => Promise<Buffer> };

function statusOf(error: any): string {
  return String(error?.response?.status ?? error?.code ?? 'err');
}

function apiMessage(error: any): string {
  const data = error?.response?.data;
  if (!data) return '';

  try {
    const json = JSON.parse(Buffer.from(data).toString('utf-8'));
    return String(json?.message || json?.error || '').replace(/\s+/g, ' ').slice(0, 55);
  } catch {
    return '';
  }
}

async function fetchAction(action: string): Promise<Buffer> {
  const apiType = TYPE_MAP[action] || action;
  const sources: Source[] = [];

  if (NSFW_ACTIONS.has(action)) {
    if (STEPHANY_NSFW_OK.has(apiType)) {
      sources.push({
        name: 'stephany',
        run: () => download(NSFW_URL, { type: apiType })
      });
    }

    sources.push({
      name: 'stellar',
      run: () => download(NSFW_BACKUP_URL, {
        inter: apiType,
        key: API_KEY
      })
    });
  } else {
    sources.push({
      name: 'stephany',
      run: () => download(MAIN_URL, { type: apiType })
    });

    sources.push({
      name: 'stellar',
      run: () => download(BACKUP_URL, {
        inter: apiType,
        key: API_KEY
      })
    });
  }

  const failed: string[] = [];
  let lastError: any;

  for (const source of sources) {
    try {
      if (DEBUG) console.log(`[INTER] ${action} → ${source.name}`);
      return await source.run();
    } catch (error: any) {
      lastError = error;
      failed.push(`${source.name}:${statusOf(error)}`);

      if (DEBUG) {
        console.warn(`[INTER] ${action} ✗ ${source.name} ${statusOf(error)}`);
      }
    }
  }

  const message = apiMessage(lastError);
  throw new Error(
    `${failed.join(' ')}${message ? ` · ${message}` : ''}`
  );
}

export default async function (sock: any, msg: any, extra: any) {
  const chatId = msg.chat || msg.from;
  const command_used = String(extra.command || '').toLowerCase();
  const currentCommand = commandAliases[command_used] || command_used;

  if (!captions[currentCommand]) return;

  const sender = msg.sender;
  if (!sender) return;

  const tags = createMentions(chatId, sock, msg, extra?.participants);
  const senderName = tags.tag(sender);

  if (NSFW_ACTIONS.has(currentCommand)) {
    const blocked = await nsfwBlockReason(chatId);

    if (blocked) {
      return sock.sendMessage(
        chatId,
        {
          text: blocked,
          mentions: [sender]
        },
        { quoted: msg }
      );
    }
  }

  try {
    const mentions = msg.mentionedJid || [];
    let targetJid = mentions[0];

    if (!targetJid && msg.quoted) {
      targetJid = msg.quoted.sender;
    }

    const targetName = targetJid
      ? tags.tag(targetJid)
      : senderName;

    const descripcion = captions[currentCommand](
      senderName,
      targetName
    );

    const buffer = await fetchAction(currentCommand);

    const symbol = getRandomSymbol();

    const caption = targetJid
      ? `${symbol} *${senderName}* ${descripcion} *${targetName}*`
      : `${symbol} *${senderName}* ${descripcion}`;

    return await sock.sendMessage(
      chatId,
      {
        video: buffer,
        gifPlayback: true,
        caption,
        mentions: tags.ids(
          targetJid
            ? [...new Set([targetJid, sender])]
            : [sender]
        ),
      },
      { quoted: msg }
    );
  } catch (error: any) {
    console.error(`[INTER] ${currentCommand}: ${error.message}`);

    return msg.reply(
      '⚠️ Error al traer la acción. Intenta de nuevo en unos momentos.'
    );
  }
}
