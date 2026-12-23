import { createEffectImage, createEffectVoice } from './effect-media.js';

// Output + background cache + six 128px sprites = at most 1,941,504 pixels.
export const MAX_ANIMATED_PIXELS = 921600;
export const SPRITE_PIXELS = 6 * 128 * 128;
export const MAX_TOTAL_SURFACE_PIXELS = MAX_ANIMATED_PIXELS * 2 + SPRITE_PIXELS;
export const TARGET_FPS = 30;
export const MAX_COUNT = 96;
export const DEFAULTS = Object.freeze({
    opacity: 1, startDelay: 0.5, duration: 0.6, speed: 10, easing: 'natural',
    size: 9, count: 12, arc: 35, gap: 0.12, layout: 'random',
    position: Object.freeze({ x: 0.65, y: 0.6 }),
    area: Object.freeze({ width: 0.5, height: 0.55 }),
    origin: Object.freeze({ x: 0.08, y: 0.2 }),
    origins: Object.freeze([Object.freeze({ x: 0.12, y: 0.85 }), Object.freeze({ x: 0.9, y: 0.12 })]),
    initialState: 'hidden', finalState: 'settled', imgSrc: '', imgSrc2: ''
});
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
function number(value, fallback) {
    return value === null || value === '' || typeof value === 'boolean' || !Number.isFinite(Number(value))
        ? fallback : Number(value);
}
function point(value, fallback) {
    return { x: clamp(number(value?.x, fallback.x), 0, 1), y: clamp(number(value?.y, fallback.y), 0, 1) };
}
export function normalizeConfig(input = {}) {
    const c = input && typeof input === 'object' ? input : {};
    const area = { width: clamp(number(c.area?.width, DEFAULTS.area.width), 0.05, 1),
        height: clamp(number(c.area?.height, DEFAULTS.area.height), 0.05, 1) };
    const position = point(c.position, DEFAULTS.position);
    position.x = clamp(position.x, area.width / 2, 1 - area.width / 2);
    position.y = clamp(position.y, area.height / 2, 1 - area.height / 2);
    return {
        lesson: c.lesson ? normalizeLesson(c.lesson) : null,
        opacity: clamp(number(c.opacity, DEFAULTS.opacity), 0, 1),
        startDelay: clamp(number(c.startDelay, DEFAULTS.startDelay), 0, 30),
        duration: clamp(number(c.duration, DEFAULTS.duration), 0.15, 5),
        speed: clamp(number(c.speed, DEFAULTS.speed), 0.25, 20),
        easing: ['smooth', 'sharp', 'elastic', 'natural'].includes(c.easing) ? c.easing : DEFAULTS.easing,
        size: clamp(number(c.size, DEFAULTS.size), 1, 30),
        count: Math.round(clamp(number(c.count, DEFAULTS.count), 1, MAX_COUNT)),
        layout: c.layout === 'grid' ? 'grid' : DEFAULTS.layout,
        arc: clamp(number(c.arc, DEFAULTS.arc), 0, 100),
        gap: clamp(number(c.gap, DEFAULTS.gap), 0, 3), area, position,
        origin: point(c.origin, DEFAULTS.origin),
        origins: (Array.isArray(c.origins) ? c.origins : DEFAULTS.origins).slice(0, 7).map(p => point(p, DEFAULTS.origin)),
        initialState: c.initialState === 'origins' ? 'origins' : DEFAULTS.initialState,
        finalState: c.finalState === 'hidden' ? 'hidden' : DEFAULTS.finalState,
        imgSrc: typeof c.imgSrc === 'string' ? c.imgSrc.trim() : '',
        imgSrc2: typeof c.imgSrc2 === 'string' ? c.imgSrc2.trim() : '',
        preloadedImages: c.preloadedImages && typeof c.preloadedImages.get === 'function' ? c.preloadedImages : null,
        layerImageSrc: typeof c.layerImageSrc === 'string' ? c.layerImageSrc : '',
        layerPlacement: c.layerPlacement === 'foreground' ? 'foreground' : 'background',
        playbackStartDelayMs: clamp(number(c.playbackStartDelayMs, 0), 0, 60000),
        onResize: typeof c.onResize === 'function' ? c.onResize : null
    };
}
export function exportConfig(config) {
    const normalized = normalizeConfig(config);
    if(normalized.lesson)return {lesson:normalized.lesson,imgSrc:normalized.imgSrc,imgSrc2:normalized.lesson.object==='custom'?normalized.imgSrc2:''};
    return Object.fromEntries(Object.keys(DEFAULTS).map(key => [key, normalized[key]]));
}
export function calculateCappedSize(w, h) {
    w = clamp(number(w, 1920), 1, 1e9); h = clamp(number(h, 1080), 1, 1e9);
    const scale = Math.min(1, Math.sqrt(MAX_ANIMATED_PIXELS / (w * h)), 4096 / w, 4096 / h);
    return { width: Math.max(1, Math.floor(w * scale)), height: Math.max(1, Math.floor(h * scale)) };
}
export function buildPlan(width, height, config) {
    const c = normalizeConfig(config);
    const aw = c.area.width * width, ah = c.area.height * height;
    let columns = 1, cell = 0;
    for (let n = 1; n <= c.count; n++) {
        const candidate = Math.min(aw / n, ah / Math.ceil(c.count / n));
        if (candidate > cell) { columns = n; cell = candidate; }
    }
    const rows = Math.ceil(c.count / columns);
    let size = Math.min(c.size / 100 * width, cell * 0.84);
    const left = c.position.x * width - columns * cell / 2;
    const top = c.position.y * height - rows * cell / 2;
    const origins = [c.origin, ...c.origins];
    const targets = Array.from({ length: c.count }, (_, i) => ({
        x: left + (i % columns + 0.5) * cell,
        y: top + (rows - 1 - Math.floor(i / columns) + 0.5) * cell
    }));
    if (c.layout === 'random') {
        // Reproducible randomness keeps replay, edit mode and export consistent.
        // Packing is bounded setup work; no collision work happens during animation.
        let seed = 0x9e3779b9;
        const random = () => {
            seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
            return (seed >>> 0) / 4294967296;
        };
        const areaLeft = c.position.x * width - aw / 2, areaTop = c.position.y * height - ah / 2;
        let packed = false;
        for (let pass = 0; pass < 5 && !packed; pass++) {
            packed = true;
            for (let i = 0; i < c.count; i++) {
                let placed = false;
                for (let attempt = 0; attempt < 64; attempt++) {
                    const x = areaLeft + size / 2 + random() * (aw - size);
                    const y = areaTop + size / 2 + random() * (ah - size);
                    let free = true;
                    for (let j = 0; j < i; j++) {
                        if (Math.abs(x - targets[j].x) < size * 1.08 && Math.abs(y - targets[j].y) < size * 1.08) { free = false; break; }
                    }
                    if (free) { targets[i].x = x; targets[i].y = y; placed = true; break; }
                }
                if (!placed) { packed = false; break; }
            }
            if (!packed) size *= 0.85;
        }
        if (!packed) {
            // Guaranteed fit even in an unusually narrow or dense rectangle.
            for (let i = 0; i < c.count; i++) {
                targets[i].x = left + (i % columns + 0.5) * cell + (random() - 0.5) * (cell - size);
                targets[i].y = top + (rows - 1 - Math.floor(i / columns) + 0.5) * cell + (random() - 0.5) * (cell - size);
            }
        }
    }
    return targets.map((target, i) => ({
        x: target.x, y: target.y,
        fromX: origins[i % origins.length].x * width,
        fromY: origins[i % origins.length].y * height,
        size, sprite: i % 6
    }));
}
function ease(t, style) {
    if (style === 'sharp') return t;
    if (style === 'smooth') return t * t * (3 - 2 * t);
    if (style === 'elastic') return clamp(1 - Math.pow(1 - t, 3) * Math.cos(t * Math.PI * 3), 0, 1);
    return 1 - Math.pow(1 - t, 3);
}


// Lessons are opt-in. A saved effect without a lesson always uses Free Movement.
export const LESSONS = {
    count: ['Counting', 'How many?', 5, 1, 'apple', 'plate'],
    add: ['Addition', 'How many altogether?', 3, 2, 'apple', 'basket'],
    subtract: ['Subtraction', 'How many are left?', 5, 2, 'ball', 'box'],
    multiply: ['Multiplication', 'How many altogether?', 3, 4, 'star', 'box'],
    divide: ['Division', 'How many in each group?', 12, 3, 'apple', 'basket'],
    compare: ['Comparison', 'Which sign fits?', 3, 5, 'star', 'plate'],
    back: ['Counting backwards', 'Count back to zero', 5, 1, 'duck', 'plate'],
    skip: ['Skip counting', 'Count in equal steps', 5, 2, 'coin', 'box'],
    fraction: ['Fractions', 'What fraction is shaded?', 3, 4, 'apple', 'none']
};
export const OBJECTS = {apple:'Apples', star:'Stars', ball:'Balls', duck:'Ducks', bunny:'Rabbits',
    coin:'Coins', heart:'Hearts', block:'Blocks', custom:'My image'};
const integer=(v,d,lo,hi)=>Math.round(clamp(number(v,d),lo,hi));
const choice=(v,list,d)=>list.includes(v)?v:d;
export function lessonLimits(mode,a){
    if(mode==='fraction')return {minA:0,maxA:12,minB:Math.max(2,a),maxB:12};
    const groups=mode==='multiply'||mode==='skip';
    return {
        minA:groups||mode==='back'?1:0, maxA:groups?12:MAX_COUNT,
        minB:groups||mode==='divide'?1:0,
        maxB:groups?12:
            mode==='divide'?12:mode==='subtract'?a:
            ['compare','add'].includes(mode)?MAX_COUNT-a:1
    };
}
export function normalizeLesson(input={}){
    const c=input||{},mode=typeof c.mode==='string'&&Object.hasOwn(LESSONS,c.mode)?c.mode:'count';
    const [, ,first,second,object,container]=LESSONS[mode];
    const {minA,maxA}=lessonLimits(mode,0);
    const a=integer(c.a,first,minA,maxA),{minB,maxB}=lessonLimits(mode,a);
    const b=integer(c.b,second,minB,maxB);
    const seconds=clamp(number(c.seconds,8),.3,86400);
    const regions=Array.isArray(c.regions)?c.regions.slice(0,13).map(r=>{
        if(!r)return null;
        const w=clamp(number(r.w,.3),.05,1),h=clamp(number(r.h,.6),.08,1);
        return {x:clamp(number(r.x,0),0,1-w),y:clamp(number(r.y,0),0,1-h),w,h};
    }):[];
    let missing=choice(c.missing,['result','first','second','term'],'result');
    if(mode==='skip')missing=missing==='term'&&a>=3?'term':'result';
    else if(!['add','subtract','multiply','divide'].includes(mode)||missing==='term'
        ||mode==='divide'&&(a%b||!a&&missing==='second')||mode==='multiply'&&!a&&missing==='second')missing='result';
    return {mode,a,b,seconds,
        interactive:c.interactive===true,encourage:c.encourage===true,highlight:c.highlight!==false,
        split:c.split===true,missing,seed:integer(c.seed,0,0,9999),
        display:choice(c.display,['digits','words','both'],'digits'),
        removal:choice(c.removal,['fly','disappear','cross','fade','move'],'fly'),
        shape:choice(c.shape,['circle','bar','objects'],'circle'),
        ...(c.voice?{voice:normalizeSpeech(c.voice)}:{}),object:choice(c.object,Object.keys(OBJECTS),object),
        layout:choice(c.layout,['auto','rows','columns','circle','scatter','ten'],'auto'),
        container:choice(c.container,['basket','box','plate','outline','none'],container),regions,
        numbers:c.numbers!==false,equation:c.equation!==false,line:c.line!==false,
        reveal:c.interactive===true||c.reveal!==false,sound:c.sound===true,
        wait:clamp(number(c.wait,1),0,Math.min(30,seconds*.6)),
        delay:clamp(number(c.delay,0),0,seconds*.25),board:c.board!==false};
}



// The same answer model drives rendering, speech, practice buttons and generation.
export function numberWord(n){
    const small='Zero One Two Three Four Five Six Seven Eight Nine Ten Eleven Twelve Thirteen Fourteen Fifteen Sixteen Seventeen Eighteen Nineteen'.split(' ');
    if(n<20)return small[n];
    if(n>=100)return 'One hundred'+(n%100?' '+numberWord(n%100).toLowerCase():'');
    return ['','','Twenty','Thirty','Forty','Fifty','Sixty','Seventy','Eighty','Ninety'][Math.floor(n/10)]
        +(n%10?'-'+small[n%10].toLowerCase():'');
}
function numberLabel(c,n){
    return c.display==='words'?numberWord(n):c.display==='both'?n+' · '+numberWord(n):String(n);
}
export function exerciseChoices(plan){
    const {c,target}=plan;
    if(c.mode==='compare')return ['<','=','>'];
    const fraction=c.mode==='fraction';
    const lowest=c.missing==='second'&&['divide','multiply'].includes(c.mode)?1:0;
    const position=(c.seed+target+c.a)%3;
    const start=Math.max(lowest,Math.min(target-position,fraction?c.b-2:144-2));
    const choices=[start,start+1,start+2];
    const offset=(c.a*7+c.b*5+c.seed)%3;
    return choices.map((_,i)=>{
        const n=choices[(i+offset)%3];
        if(fraction)return n+'/'+c.b;
        return numberLabel(c,n);
    });
}
export function generateExercises(input,settings={},random=Math.random){
    const c=normalizeLesson(input),m=c.mode;
    const low=integer(settings.min,0,0,144),high=integer(settings.max,10,0,144);
    const count=integer(settings.count,10,1,30);
    const level=choice(settings.level,['easy','mixed','challenge'],'mixed');
    const candidates=[];
    // Enumerate legal pairs so impossible requests always terminate. Both the
    // shown quantities and the result must fit the selected range.
    const limits=lessonLimits(m,0);
    for(let a=Math.max(low,limits.minA);a<=Math.min(high,limits.maxA);a++){
        const bounds=lessonLimits(m,a);
        const unary=m==='count'||m==='back';
        for(let b=unary?1:Math.max(low,bounds.minB);b<=(unary?1:Math.min(high,bounds.maxB));b++){
            if(m==='divide'&&a%b)continue;
            if(m==='fraction'&&(a===0||a>=b))continue;
            if(m==='skip'&&a<(c.missing==='term'?3:2))continue;
            const result={add:a+b,subtract:a-b,multiply:a*b,divide:a/b,skip:a*b}[m];
            if(result!==undefined&&(result<low||result>high))continue;
            if(c.missing!=='result'&&(m==='multiply'&&!a||m==='divide'&&!a&&c.missing==='second'))continue;
            const weight=Math.max(a,b,result||0)+(m==='compare'?-Math.abs(a-b):Math.min(a,b)*.4);
            candidates.push({a,b,weight});
        }
    }
    if(!candidates.length)return [];
    candidates.sort((x,y)=>x.weight-y.weight);
    const length=Math.max(count,Math.ceil(candidates.length/2));
    const pool=level==='easy'?candidates.slice(0,length):level==='challenge'?candidates.slice(-length):candidates;
    const result=[];
    while(result.length<count){
        const remaining=pool.slice();
        while(remaining.length&&result.length<count){
            const [pair]=remaining.splice(Math.floor(random()*remaining.length),1);
            const lesson=normalizeLesson({...c,a:pair.a,b:pair.b,seed:Math.floor(random()*10000),
                voice:c.voice?{...c.voice,narration:0}:undefined,regions:[]});
            result.push(lesson);
        }
    }
    return result;
}

// The keys are independent of language so the same timeline can use a
// teacher's recordings in any language. Device speech uses local phrases.
export const VOICE_WORDS = {
    en:['plus','minus','times','divided by','equals','greater than','less than','remainder','How many?','What is','Which is greater?','Count back to zero','Count by','Excellent!','Well done!','Try again.','Let’s count together.','Can you find the answer?','out of','What fraction is shaded?'],
    es:['más','menos','por','dividido entre','es igual a','mayor que','menor que','resto','¿Cuántos hay?','¿Cuánto es','¿Cuál es mayor?','Cuenta hacia atrás hasta cero','Cuenta de','¡Excelente!','¡Muy bien!','Inténtalo otra vez.','Contemos juntos.','¿Puedes encontrar la respuesta?','de','¿Qué fracción está coloreada?'],
    fr:['plus','moins','fois','divisé par','égale','supérieur à','inférieur à','reste','Combien ?','Combien font','Quel est le plus grand ?','Compte à rebours','Compte de','Excellent !','Bravo !','Réessaie.','Comptons ensemble.','Peux-tu trouver la réponse ?','sur','Quelle fraction est coloriée ?'],
    de:['plus','minus','mal','geteilt durch','ist gleich','größer als','kleiner als','Rest','Wie viele?','Was ist','Welche Zahl ist größer?','Zähle rückwärts bis null','Zähle in Schritten von','Ausgezeichnet!','Gut gemacht!','Versuch es noch einmal.','Zählen wir zusammen.','Findest du die Antwort?','von','Welcher Bruch ist eingefärbt?'],
    he:['ועוד','פחות','כפול','לחלק ל','שווה','גדול מ','קטן מ','שארית','כמה יש?','כמה זה','מה גדול יותר?','נספור לאחור עד אפס','נספור בדילוגים של','מצוין!','כל הכבוד!','נסו שוב.','בואו נספור יחד.','מה התשובה?','מתוך','איזה חלק צבוע?']
};
export const VOICE_KEYS = ['plus','minus','times','divided-by','equals','greater-than','less-than','remainder','how-many','what-is','which-is-greater','count-back','count-by','excellent','well-done','try-again','count-together','find-answer','out-of','fraction'];

function normalizeSpeech(v){
    const type=v.type==='device'?'device':'pack';
    const clips={};
    if(type==='pack')for(const [key,clip] of Object.entries(v.clips||{})){
        if(!/^\d{1,3}$/.test(key)&&!VOICE_KEYS.includes(key))continue;
        if(typeof clip?.src!=='string'||!clip.src)continue;
        clips[key]={src:clip.src,seconds:clamp(number(clip.seconds,.7),.05,15)};
    }
    return {type,id:String(v.id||'').slice(0,128),name:String(v.name||'').slice(0,128),
        lang:String(v.lang||'en').slice(0,32),clips,
        narration:clamp(number(v.narration,0),0,86400),
        style:choice(v.style,['count','equation','both','question'],'count'),
        volume:clamp(number(v.volume,1),0,1),pause:clamp(number(v.pause,.16),0,2)};
}

function planSpeech(plan){
    const {c,steps,group,take,result,rem}=plan;
    const {a,b,voice,mode:m}=c;
    const words=VOICE_WORDS[voice.lang.split('-')[0].toLowerCase()];
    const counts=['count','both'].includes(voice.style);
    const equation=['equation','both'].includes(voice.style);
    const quiz=voice.style==='question';
    const op={add:'plus',subtract:'minus',multiply:'times',divide:'divided-by'}[m];
    const comparison=m==='compare', simple=!op&&!comparison;
    const sign=result==='='?'equals':result==='>'?'greater-than':'less-than';
    const answer=rem?[result,'remainder',rem]:[result];
    const expression=[a,op,b];
    const before=[], finalCount=[], during=Array.from({length:steps},()=>[]), question=[], after=[];
    const gap=c.missing!=='result';
    if(c.encourage&&counts&&!gap)before.push('count-together');
    if(counts&&!gap){
        if(steps&&(take||m==='add'))before.push(a);
        for(let i=1;i<=steps;i++){
            const n=take?a-i:group?i*b:m==='add'?a+i:comparison&&i>a?i-a:i;
            // A running total must never give away a hidden answer.
            if(i<steps||comparison||m==='divide')during[i-1].push(n);
            else if(c.reveal&&!equation)after.push(n);
        }
        if(!steps&&c.reveal&&!equation)after.push(result==='='?0:result);
    }
    if(gap){
        if(quiz||c.encourage)question.push('find-answer');
        if(c.reveal)after.push(plan.target);
    }else if(m==='fraction'){
        if(quiz)question.push('fraction');
        if(c.reveal&&(quiz||equation))after.push(a,'out-of',b);
    }else if(quiz){
        if(op)question.push('what-is',...expression);
        else if(comparison)question.push('which-is-greater',a,b);
        else if(m==='skip')question.push('count-by',b);
        else question.push(m==='back'?'count-back':'how-many');
    }
    if(c.interactive&&c.encourage&&!question.length)question.push('find-answer');
    if(!gap&&m!=='fraction'&&c.reveal&&(quiz||equation)){
        if(counts&&op&&m!=='divide')finalCount.push(result);
        if(comparison)after.push(a,sign,b);
        else if(op)after.push(...(quiz?[]:[...expression,'equals']),...answer);
        else if(m==='skip'&&!counts&&!quiz)after.push(...Array.from({length:a},(_,i)=>(i+1)*b));
        else after.push(result);
    }else if(!gap&&m!=='fraction'&&!c.reveal&&equation&&!counts){
        question.push(...(simple?['how-many']:comparison?['which-is-greater',a,b]:expression));
    }
    const needed=new Set(),missing=new Set(),cues=[];
    function phrase(keys){
        let length=0;
        const parts=[];
        for(const value of keys){
            const key=String(value),numeric=/^\d+$/.test(key);
            const text=numeric?key:words?.[VOICE_KEYS.indexOf(key)];
            needed.add(key);
            const clip=voice.clips[key];
            if(voice.type==='pack'?!clip:!text){missing.add(key);continue;}
            const seconds=clip?.seconds??(numeric ? .82+.22*(key.length-1):.68+.22*text.split(' ').length);
            parts.push({at:length,key,text:text||key,seconds});
            length+=seconds+voice.pause;
        }
        // Don't read a broken equation when an operator or operand is absent.
        if(parts.length!==keys.length&&keys.length>1)return {length:0,parts:[]};
        return {length,parts};
    }
    function place(part,time){
        for(const cue of part.parts)cues.push({...cue,at:time+cue.at});
    }
    const welcome=before[0]==='count-together'?phrase([before.shift()]):phrase([]);
    const initial=phrase(before),rows=during.map(phrase),ask=phrase(question);
    const praise=phrase(c.encourage&&c.reveal?[c.seed%2?'excellent':'well-done']:[]);
    if(c.encourage&&c.interactive)plan.retry=phrase(['try-again']).parts;
    const total=phrase(finalCount),end=phrase(after);
    plan.needed=[...needed];plan.missing=[...missing];plan.cues=cues;
    if(![welcome,initial,ask,total,end,praise,...rows].some(p=>p.length))return;
    const intro=voice.narration+Math.max(plan.intro,c.delay+welcome.length+initial.length);
    const wait=c.reveal?c.wait:0;
    const hold=Math.max(.75,total.length+end.length+praise.length+.2);
    const motion=.25;
    const minimum=intro+steps*motion+rows.reduce((s,p)=>s+p.length,0)+ask.length+wait+hold;
    plan.duration=Math.max(c.seconds,Math.ceil(minimum*100)/100);
    const spare=(plan.duration-minimum)/Math.max(steps,1);
    place(welcome,voice.narration+c.delay);
    place(initial,voice.narration+c.delay+welcome.length);
    for(const [i,row] of rows.entries())for(const part of row.parts)part.step=i;
    if(counts&&!gap&&steps&&m!=='divide'&&!comparison){
        const lastCue=total.parts[0]||end.parts[0];
        if(lastCue&&lastCue.key===String(result))lastCue.step=steps-1;
    }
    plan.intro=intro;
    plan.beats=[];
    let t=intro;
    for(const row of rows){
        const start=t;
        t+=motion+spare;
        plan.beats.push({start,land:t});
        place(row,t);
        t+=row.length;
    }
    if(!steps)t+=spare;
    place(ask,t);
    plan.last=t+ask.length;
    plan.finish=plan.last+wait;
    place(total,plan.finish);
    place(end,plan.finish+total.length);
    place(praise,plan.finish+total.length+end.length);
}

// Establish the quantities once. Every label, jump, item and sound uses this
// plan, including zero, equality and non-exact sharing.
export function lessonPlan(input){
    const c=normalizeLesson(input),{mode:m,a,b}=c;
    const rem=m==='divide'?a%b:0;
    const result={fraction:a,count:a,back:0,skip:a*b,add:a+b,subtract:a-b,multiply:a*b,divide:Math.floor(a/b),
        compare:a===b?'=':a>b?'>':'<'}[m];
    const group=m==='multiply'||m==='skip',take=m==='subtract'||m==='back';
    const counts=m==='fraction'?[b]:take&&c.removal==='move'?[a,0]:group?Array(a).fill(b):m==='divide'?[...Array(b).fill(result),...(rem?[rem]:[])]:
        m==='compare'?[a,b]:[m==='add'?result:a];
    const count=counts.reduce((sum,n)=>sum+n,0);
    const steps=m==='fraction'?a:group?a:m==='add'||m==='subtract'?b:count;
    const intro=c.delay+Math.min(.38,c.seconds*.06);
    const finish=c.seconds-Math.min(.95,c.seconds*.18);
    const wait=c.reveal?Math.min(c.wait,Math.max(0,finish-intro-c.seconds*.26)):0;
    const last=finish-wait;
    const op={add:'+',subtract:'−',multiply:'×',divide:'÷'}[m];
    const sequence=Array.from({length:a},(_,i)=>(i+1)*b);
    const term=Math.floor(a/2);
    const target=c.missing==='first'?a:c.missing==='second'?b:c.missing==='term'?sequence[term]:result;
    const question=op?(c.missing==='first'?'?':a)+' '+op+' '+(c.missing==='second'?'?':b)+' = '+(c.missing==='result'?'?':result):
        m==='compare'?a+'  ?  '+b:m==='skip'&&c.missing==='term'?sequence.map((n,i)=>i===term?'?':n).join(', '):
        m==='back'&&c.interactive?'How many are left?':LESSONS[m][1];
    const answer=op?a+' '+op+' '+b+' = '+result+(rem?'  R '+rem:''):m==='compare'?a+'  '+result+'  '+b:
        m==='skip'?sequence.join(', '):m==='fraction'?a+' / '+b:String(result);
    const max=Math.max(1,group?result:m==='add'?a+b:m==='compare'?Math.max(a,b):a);
    const correct=m==='fraction'?a+'/'+b:m==='compare'?result:numberLabel(c,target);
    const plan={c,target,correct,counts,count,steps,result,rem,group,take,question,answer,intro,last,finish,max,duration:c.seconds};
    if(c.voice)planSpeech(plan);
    if(c.interactive)plan.duration=Math.max(plan.duration,plan.finish+1.45);
    return plan;
}

export function lessonFrame(plan,time){
    const {c,steps,intro,last,finish,take,group,count}=plan;
    let progress=steps*clamp((time-intro)/Math.max(.00001,last-intro),0,1);
    if(plan.beats){
        const i=plan.beats.findIndex(beat=>time<beat.land);
        const beat=plan.beats[i];
        progress=i<0?steps:i+.8*clamp((time-beat.start)/(beat.land-beat.start),0,1);
    }
    const done=Math.min(steps,Math.floor(progress+1e-8));
    const part=done===steps?1:clamp((progress-done)*1.25,0,1);
    const landed=Math.min(steps,done+(part===1?1:0));
    const value=take?count-landed:group?landed*c.b:c.mode==='add'?c.a+landed:landed;
    return {done,part,landed,value,answer:c.reveal&&time>=finish,
        waiting:time>=last&&time<finish&&c.reveal,progress};
}

// Pack within each container using normalized coordinates. A custom rectangle
// is expressed relative to the item stage so it also fits portrait slides.
export function lessonRegions(plan,w,h){
    const n=plan.counts.length;
    let cols=1,best=0;
    for(let j=1;j<=n;j++){
        const score=Math.min(w/j,h/Math.ceil(n/j)*1.3);
        if(score>best){cols=j;best=score;}
    }
    if(n===2&&w>=h)cols=2;
    const rows=Math.ceil(n/cols);
    return plan.counts.map((count,i)=>{
        const row=Math.floor(i/cols),inRow=Math.min(cols,n-row*cols);
        return plan.c.regions[i]||{x:(i%cols+(cols-inRow)/2+.025)/cols,y:(row+.04)/rows,w:.95/cols,h:.92/rows};
    });
}
function packLesson(count,w,h,layout){
    if(!count)return [];
    const circle=layout==='circle'&&count>1;
    if(circle){
        const size=Math.min(w,h)*Math.sin(Math.PI/count)/(1+Math.sin(Math.PI/count))*.87;
        const r=(Math.min(w,h)-size)/2;
        return Array.from({length:count},(_,i)=>{
            const theta=2*Math.PI*i/count-Math.PI/2;
            return {x:w/2+r*Math.cos(theta),y:h/2+r*Math.sin(theta),size};
        });
    }
    const vertical=layout==='columns';
    const width=vertical?h:w,height=vertical?w:h;
    let columns=1,unit=0;
    if(layout==='rows'){
        columns=Math.min(count,count<=20?5:10);
        unit=Math.min(width/columns,height/Math.ceil(count/columns));
    }else for(let j=1;j<=count;j++){
        const fit=Math.min(width/j,height/Math.ceil(count/j));
        if(fit>=unit){unit=fit;columns=j;}
    }
    const rows=Math.ceil(count/columns),scatter=layout==='scatter';
    return Array.from({length:count},(_,i)=>{
        const row=Math.floor(i/columns),line=count-row*columns;
        const used=Math.min(columns,line);
        const x=width/2+(i%columns-(used-1)/2+(scatter ? .14*Math.sin(i*31+3):0))*unit;
        const y=height/2+(row-(rows-1)/2+(scatter ? .14*Math.cos(i*21):0))*unit;
        return {x:vertical?y:x,y:vertical?x:y,size:unit*(scatter ? .66:.88)};
    });
}


// Original vector sprites, rasterized once into the same small atlas used by
// Free Movement. No fonts, external image files or network are required.
export function illustrate(g,key){
    const path=(d,fill)=>{g.fillStyle=fill;g.fill(new Path2D(d));};
    const oval=(x,y,w,h,color,rotation=0)=>{
        g.beginPath();g.ellipse(x,y,w,h,rotation,0,Math.PI*2);g.fillStyle=color;g.fill();
    };
    const dot=(x,y,r,color)=>oval(x,y,r,r,color);
    const shaded=(a,b)=>{
        const gradient=g.createLinearGradient(42,18,88,117);
        gradient.addColorStop(0,a);gradient.addColorStop(1,b);return gradient;
    };
    const eyes=()=>{
        for(const x of [46,82]){dot(x,70,5,'#252540');dot(x-1,68,1.7,'white');}
        path('M54 78 Q64 85 74 78 Q64 95 54 78','#43273f');
    };
    switch(key){
        case 'star':
            path('M59 14 Q64 3 70 15 L85 43 116 48 Q128 51 119 60 L96 82 101 113 Q103 124 91 119 L64 104 34 119 Q24 124 26 112 L31 82 9 60 Q0 51 12 48 L44 43Z',shaded('#ffdf46','#ff971e'));
            path('M31 55L49 51 62 23 59 58 28 60Z','#fff4a2');eyes();break;
        case 'heart':
            path('M64 117 C47 105 5 77 5 44 C5 11 46 3 64 32 C82 3 123 11 123 44 C123 75 83 105 64 117',shaded('#ff799b','#d22262'));
            oval(30,35,7,13,'#ffbcd4',.8);break;
        case 'ball':
            dot(64,64,57,shaded('#70daff','#1167d6'));
            path('M16 34 Q71 7 115 81 Q76 118 17 96 Q88 101 98 83 Q69 37 16 34','#fff5d0');
            path('M15 93 Q19 58 75 10 Q35 31 23 43 Q9 67 15 93','#ff8f40');
            oval(41,29,6,14,'#ffffffa8',.86);break;
        case 'coin':
            dot(64,67,56,'#b66918');dot(64,62,56,shaded('#fff07c','#ffb022'));dot(64,62,45,'#dd821a');
            dot(64,64,43,shaded('#ffb525','#ffe577'));
            path('M64 26L75 50 101 54 82 72 86 97 64 85 42 97 46 72 27 54 53 50Z','#c77a10');
            path('M64 24L75 48 101 52 82 70 86 95 64 83 42 95 46 70 27 52 53 48Z','#fff5a4');break;
        case 'duck':
            path('M40 56 Q87 83 116 50 Q129 105 78 115 Q8 122 19 72Z',shaded('#fff373','#ffad29'));
            dot(48,44,32,shaded('#fff888','#ffc02a'));
            path('M24 46 L4 49 Q3 64 27 61 Q38 54 24 46','#fb7324');
            dot(37,38,5,'#252540');dot(36,36,2,'white');
            path('M51 77 Q68 63 97 79 Q82 110 53 96 Q43 88 51 77','#ffc62b');break;
        case 'bunny':
            for(const x of [43,85]){
                const angle=x===43?-.2:.2;
                oval(x,39,16,37,'#ab94cf',angle);oval(x,36,8,26,'#ffbdd6',angle);
            }
            oval(64,80,51,40,shaded('#e1d5ff','#ae99dc'));eyes();
            oval(64,81,5,3,'#e7799b');oval(30,82,8,4,'#f0accc');oval(98,82,8,4,'#f0accc');break;
        case 'block':
            path('M9 31L65 5 119 31 119 95 65 123 9 95Z','#2067bf');
            path('M9 31L65 5 119 31 65 58Z','#72e4dd');path('M9 31L65 58 65 123 9 95Z','#22adab');
            path('M18 46L56 65 56 108 18 89Z','#acf7e4');path('M74 65L110 46 110 89 74 108Z','#77b6ff');break;
        default:
            path('M60 45 Q68 22 51 9 L60 5 Q77 17 67 45Z','#77452a');
            path('M67 32 Q66 5 103 7 Q99 31 67 32','#41985a');
            path('M64 36 C25 14 4 49 15 80 C26 114 40 129 63 116 C87 127 103 115 114 80 C128 33 92 19 64 36',shaded('#ff6052','#cd1636'));
            oval(36,54,7,15,'#ffaba0',.51);break;
    }
}

const ink='#23375a',teal='#087b72',orange='#c05626';
function box(g,x,y,w,h,r,color,stroke='',line=1){
    g.beginPath();g.roundRect(x,y,w,h,Math.min(r,w/2,h/2));g.fillStyle=color;g.fill();
    if(stroke){g.strokeStyle=stroke;g.lineWidth=line;g.stroke();}
}
function label(g,text,x,y,size,color,maxWidth){
    if(maxWidth<=0)return;
    g.font='700 '+Math.max(1,size)+'px "Segoe UI",sans-serif';g.textAlign='center';g.textBaseline='middle';
    g.fillStyle=color;g.fillText(String(text),x,y,maxWidth);
}
function line(g,x,y,ex,ey,width,color){
    g.beginPath();g.moveTo(x,y);g.lineTo(ex,ey);g.lineWidth=width;g.strokeStyle=color;g.stroke();
}
function container(g,kind,x,y,w,h,accent,active){
    const unit=Math.min(w,h);
    const border=active?accent:'#ccdada',stroke=unit*(active ? .022:.009);
    if(kind==='none')return;
    if(kind==='basket'){
        box(g,x+w*.03,y,w*.94,h,unit*.15,'#fff0d5',active?accent:'#e9bb74',stroke);
        box(g,x+w*.03,y+h*.79,w*.94,h*.21,unit*.1,'#db8945');
        for(let j=0;j<2;j++){
            for(let i=0;i<10;i++){
                box(g,x+w*(.048+i*.091),y+h*(.811+j*.084),w*.084,h*.073,unit*.013,(i+j)%2?'#f6b965':'#ef9e4d');
            }
        }
        box(g,x,y+h*.748,w,h*.085,unit*.04,'#b76736');
        box(g,x,y+h*.741,w,h*.06,unit*.03,'#ffc774');
    }else if(kind==='plate'){
        g.beginPath();g.ellipse(x+w/2,y+h/2,w/2,h/2,0,0,Math.PI*2);g.fillStyle='#cce6ed';g.fill();
        g.strokeStyle=border;g.lineWidth=stroke;g.stroke();
        g.beginPath();g.ellipse(x+w/2,y+h*.49,w*.45,h*.43,0,0,Math.PI*2);g.fillStyle='#faffff';g.fill();
    }else if(kind==='box'){
        box(g,x,y,w,h,unit*.1,active?'#e0f5ee':'#edf2f8',border,stroke);
        box(g,x+w*.035,y+h*.91,w*.93,h*.06,unit*.018,accent+'50');
    }else{
        g.setLineDash([unit*.055,unit*.034]);box(g,x,y,w,h,unit*.09,'#ffffffad',border,stroke);g.setLineDash([]);
    }
}


// Reserve every cell including the empty ones, with five cells on each row.
function tenFrame(count,w,h){
    const frames=Math.max(1,Math.ceil(count/10));
    let cols=1,cell=0;
    for(let j=1;j<=frames;j++){
        const fit=Math.min(w/(j*5.35-.35),h/(Math.ceil(frames/j)*2.35-.35));
        if(fit>cell){cell=fit;cols=j;}
    }
    const rows=Math.ceil(frames/cols);
    return Array.from({length:frames*10},(_,i)=>{
        const frame=Math.floor(i/10),r=Math.floor(frame/cols),used=Math.min(cols,frames-r*cols);
        const x=w/2+cell*((frame%cols-(used-1)/2)*5.35+i%5-2);
        const y=h/2+cell*((r-(rows-1)/2)*2.35+Math.floor(i%10/5)-.5);
        return {x,y,size:cell*.8,cell};
    });
}
function paintFraction(g,plan,f,stage,focus){
    const {c}=plan,n=c.b,x=stage.x+stage.w/2,y=stage.y+stage.h/2;
    const u=Math.min(stage.w,stage.h),r=u*.46;
    for(let i=0;i<n;i++){
        const active=focus?.step===i,amount=clamp(f.progress-i,0,1);
        const fill=active?'#ffc44c':teal;
        if(c.shape==='bar'){
            const step=stage.w*.88/n,left=x+(i-n/2)*step,height=Math.min(stage.h*.62,stage.w*.38);
            box(g,left,y-height/2,step,height,.008*u,'#deecef','#92afba',.004*u);
            if(amount)box(g,left,y-height/2,step*amount,height,.008*u,fill,'#fffdf6',.009*u);
        }else{
            const a=-Math.PI/2+2*Math.PI*i/n;
            function slice(fraction,color){
                g.beginPath();g.moveTo(x,y);g.arc(x,y,r*(active?1.05:1),a,a+fraction*2*Math.PI/n);
                g.closePath();g.fillStyle=color;g.fill();g.strokeStyle='#fffdf6';g.lineWidth=.012*u;g.stroke();
            }
            slice(1,'#d1e1e6');if(amount)slice(amount,fill);
        }
    }
}

export function lessonStage(c,w,h){
    const top=c.equation ? .225:.075,bottom=c.interactive ? .28:c.line ? (c.numbers ? .26:.2):c.numbers ? .14:.065;
    return {x:w*.06,y:h*top,w:w*.88,h:h*(1-top-bottom)};
}
function lessonGeometry(plan,w,h){
    const {c,counts}=plan,stage=lessonStage(c,w,h);
    const groups=lessonRegions(plan,stage.w,stage.h).map((r,i)=>{
        const x=stage.x+r.x*stage.w,y=stage.y+r.y*stage.h,width=r.w*stage.w,height=r.h*stage.h;
        const capacity=plan.take&&i===1?plan.steps:counts[i];
        if(c.layout==='ten'){
            const cells=tenFrame(capacity,width,height);
            for(const p of cells){p.x+=x;p.y+=y;}
            return {x,y,w:width,h:height,cells,slots:cells.slice(0,capacity)};
        }
        const inset=c.container==='plate' ? .165:c.container==='none' ? .015:.067;
        const bottom=c.container==='basket' ? .29:c.container==='plate' ? .165:c.container==='box' ? .13:.055;
        const slots=packLesson(capacity,width*(1-2*inset),height*(1-inset-bottom),c.layout);
        for(const p of slots){p.x+=x+width*inset;p.y+=y+height*inset;}
        return {x,y,w:width,h:height,slots};
    });
    // All groups use the same scale. Objects must not look larger simply
    // because there are fewer of them on one side of a comparison.
    const items=[];
    let size=Math.min(w,h)*.31;
    for(const [i,group] of groups.entries()){
        if(plan.take&&i===1)continue;
        for(const [j,p] of group.slots.entries()){
            size=Math.min(size,p.size);
            const index=items.length;
            const order=c.mode==='divide'?(i===c.b?plan.count-plan.rem+j:j*c.b+i):index;
            const step=plan.group?i:plan.take?plan.count-1-index:c.mode==='add'?index-c.a:order;
            const target=plan.take&&step<plan.steps?groups[1]?.slots[step]:null;
            if(target)size=Math.min(size,target.size);
            items.push({...p,group:i,order,step,target});
        }
    }
    return {groups,items,size,stage};
}
function drawLine(g,plan,f,w,h){
    const {c,max,group,take}=plan;
    const u=Math.min(w,h),x0=.1*w,span=.8*w,y=.893*h;
    const x=k=>x0+span*k/max;
    const start=take||c.mode==='add'?c.a:0;
    const interval=group?c.b:take?-1:1;
    const compare=c.mode==='compare';
    const stride=max<=12?1:Math.ceil(max/12);
    line(g,x0,y,x(max),y,.007*u,'#b2c9ca');
    const from=compare?0:start+interval*f.done;
    const next=compare?0:start+interval*Math.min(plan.steps,f.done+1);
    const current=compare?0:from+(next-from)*f.part;
    if(!compare)line(g,x(start),y,x(current),y,.009*u,take?orange:teal);
    for(let k=0;k<=max;k++){
        const main=k%stride===0||k===max;
        line(g,x(k),y-.008*u,x(k),y+(main ? .018:.009)*u,.0035*u,ink);
        if(c.numbers&&main&&(k===max||x(max)-x(k)>.05*u)){
            const masked=!f.answer&&!compare&&c.mode!=='divide'&&k===plan.target;
            label(g,masked?'?':k,x(k),y+.044*u,.038*u,ink,Math.min(.08*u,span/max*stride*.89));
        }
    }
    const marker=(k,color,lift=0)=>{
        g.beginPath();g.arc(x(k),y-lift,.017*u,0,2*Math.PI);g.fillStyle=color;g.fill();
        g.strokeStyle='#ffffff';g.lineWidth=u*.004;g.stroke();
    };
    if(compare){
        if(f.landed>=c.a)marker(c.a,orange);
        if(f.landed>=plan.count)marker(c.b,teal,c.a===c.b ? .04*u:0);
    }else{
        if(f.progress>0&&(max<=24||group)){
            for(let i=0;i<Math.min(plan.steps,f.done+1);i++){
                const a=start+i*interval,b=a+interval;
                g.beginPath();g.moveTo(x(a),y);g.quadraticCurveTo((x(a)+x(b))/2,y-.084*u,x(b),y);
                g.strokeStyle=i<f.done?'#92c9bd':take?orange:teal;g.lineWidth=.004*u;g.stroke();
            }
        }
        marker(current,take?orange:teal,.042*u*4*f.part*(1-f.part));
    }
}
function renderLesson(g,atlas,plan,geometry,time,w,h,focus=null,asking=false,answered=false){
    const f=lessonFrame(plan,time),{c,take,steps,group,counts}=plan;
    const {groups,items,size}=geometry,u=Math.min(w,h);
    const m=c.mode,comparison=m==='compare',isShare=m==='divide';
    const counting=['count','back','skip'].includes(m);
    const solved=f.answer, fraction=m==='fraction',gap=c.missing!=='result';
    const fractionDiagram=fraction&&c.shape!=='objects';
    const accent=take?orange:teal;
    g.save();g.lineCap='round';
    if(c.board){
        box(g,.027*w,.035*h,.946*w,.93*h,.042*u,'#fffdf6fa','#fff',.004*u);
    }
    if(c.equation){
        const simple=counting&&m!=='skip';
        const title=simple&&c.numbers?plan.question:solved?
            (simple?numberLabel(c,plan.result):plan.answer):plan.question;
        const sub=gap&&!solved?'Find the missing number':m==='multiply'&&c.numbers?Array(c.a).fill(c.b).join(' + '):
            m==='skip'?'Count by '+c.b:'';
        const titleY=h*(sub ? .108:.134);
        const pulse=solved?Math.sin(Math.PI*clamp((time-plan.finish)/.33,0,1))*.009:0;
        if(!c.board)box(g,w*.16,h*.048,w*.68,h*.17,.03*u,'#fffdf6ed');
        const heading=c.display==='words'&&!fraction?title.replace(/\d+/g,raw=>numberWord(Number(raw))):title;
        label(g,heading,w*.5,titleY,u*((counting ? .066:.091)+pulse),solved?teal:ink,w*(c.board ? .79:.6));
        if(sub)label(g,c.display==='words'?sub.replace(/\d+/g,raw=>numberWord(Number(raw))):sub,w*.5,h*.19,.039*u,ink,w*.65);
    }
    const landing=f.done===steps?steps-1:f.done;
    const beat=f.done===steps?0:Math.sin(f.part*Math.PI);
    if(fractionDiagram)paintFraction(g,plan,f,geometry.stage,focus);
    else for(const [i,p] of groups.entries()){
        if(p.cells){
            for(const {x,y,cell} of p.cells)box(g,x-cell/2,y-cell/2,cell,cell,.025*cell,'#f7fcfd','#77a6ac',.024*cell);
            continue;
        }
        const current=group?landing===i:isShare?(landing>=plan.count-plan.rem?i===c.b:i===landing%c.b):
            comparison?i===(landing<c.a?0:1):false;
        const remainder=isShare&&i===c.b;
        container(g,remainder?'outline':c.container,p.x,p.y,p.w,p.h,remainder?orange:i%2?'#437bc4':accent,
            (current&&time>=plan.intro&&time<plan.last)||remainder);
        if(remainder&&solved)label(g,'Left over',p.x+p.w/2,p.y+p.h*.92,.031*u,orange,p.w*.87);
    }
    if(!fractionDiagram)for(const p of items){
        const q=clamp(f.progress-p.step,0,1);
        const moved=ease(clamp(q*1.25,0,1),'smooth');
        const persist=take&&['cross','fade','move'].includes(c.removal);
        const change=take?(persist?1:1-moved):moved;
        if(change<=0&&!fraction)continue;
        const hot=p.step===landing&&f.done<steps&&f.part>0&&f.part<1&&time>=plan.intro;
        const jump=Math.sin(moved*Math.PI);
        let x=p.x,y=p.y;
        if(isShare||m==='add'){
            x+=(w*.5-p.x)*(1-change);
            y+=(h*.2-p.y)*(1-change)-jump*.042*u;
        }else if(p.target){
            x+=(p.target.x-x)*moved;
            y+=(p.target.y-y)*moved-jump*.09*u;
        }else if(take&&c.removal==='fly'){
            y-=size*.55*(1-change);x+=size*.36*(1-change);
        }else if(!take&&!fraction)y-=size*.3*(1-change);
        const glowing=focus&&p.step===(take?focus.step+1:focus.step);
        const scale=glowing?1+.12*focus.strength:1;
        const d=size*(fraction||take&&c.removal==='disappear'?1:.57+.43*change+beat*(hot ? .11:0))*scale;
        const added=m==='add'&&c.split&&p.step>=0;
        if(glowing||hot||fraction&&change>0||m==='add'&&c.split){
            g.beginPath();g.arc(x,y,d*.54,0,2*Math.PI);
            g.fillStyle=glowing?'#ffdc64':fraction?'#76dec9':m==='add'&&c.split?(added?'#c2ebda':'#ffe1c9'):take?'#ffb08090':'#98e2cd8a';g.fill();
        }
        g.globalAlpha=fraction ? .18+.82*change:take&&c.removal==='fade'?1-.85*moved:
            take&&c.removal==='cross'?1-.5*moved:change;
        g.drawImage(atlas,added?128:0,0,128,128,x-d/2,y-d/2,d,d);
        g.globalAlpha=1;
        if(take&&c.removal==='cross'&&moved>0){
            const r=d*.35;
            for(const sign of [-1,1])line(g,x-r,y-sign*r,x-r+2*r*moved,y-sign*r+2*sign*r*moved,d*.075,'#b42c49');
        }
    }
    if(c.numbers&&!asking){
        const all=f.landed===steps;
        const hide=(all||gap)&&!solved&&!comparison;
        let value=hide?'?':numberLabel(c,gap&&solved?plan.target:f.value);
        if(fraction)value=hide?'?':numberLabel(c,f.landed)+' out of '+numberLabel(c,c.b);
        if(comparison)value=numberLabel(c,Math.min(f.landed,c.a))+'   '+(solved?plan.result:'·')+'   '+numberLabel(c,Math.max(0,f.landed-c.a));
        if(isShare&&!gap)value=solved?numberLabel(c,plan.result)+' each'+(plan.rem?'  ·  '+plan.rem+' left over':''):
            all?'?':numberLabel(c,f.landed)+' shared';
        const bw=Math.min(w*.65,Math.max(u*.105,u*.031*value.length+.052*u));
        const y=h*(c.line||answered ? .785:.902);
        const bump=(.5+.5*Math.cos(f.part*Math.PI))*(f.done<steps&&time>=plan.intro?1:0);
        box(g,w*.5-bw/2,y-.041*u,bw,.082*u,.04*u,solved?teal:ink);
        label(g,value,w*.5,y,u*(.052+.005*bump),'#fff',bw*.87);
    }
    if(answered){
        box(g,w*.22,h*.855,w*.56,h*.088,u*.04,'#d3f4e4');
        label(g,c.seed%2?'Excellent!':'Well done!',w*.5,h*.899,.047*u,teal,w*.49);
    }else if(c.line&&!asking&&!fraction&&(!gap||solved)){
        if(!c.board)box(g,w*.056,h*.848,w*.888,h*.113,.023*u,'#fffdf6f0');
        drawLine(g,plan,f,w,h);
    }
    g.restore();
    return f;
}

// A short optional cue is generated locally. Scrubbing, thumbnails, skipped
// frames and background tabs never queue a burst of sounds.
function lessonAudio(){
    let audio,last=-Infinity;
    function unlock(){
        if(!globalThis.AudioContext)return;
        try{
            audio??=new AudioContext();
            if(audio.state==='suspended')audio.resume().catch(()=>{});
        }catch{}
    }
    function cue(n,down){
        unlock();
        if(!audio||audio.state!=='running'||audio.currentTime-last<.085)return;
        const at=last=audio.currentTime,tone=audio.createOscillator(),gain=audio.createGain();
        const note=[0,2,4,7,9,12][n%6];
        const pitch=440*2**((down?12-note:note)/12);
        tone.frequency.setValueAtTime(pitch,at);tone.frequency.exponentialRampToValueAtTime(pitch*(down ? .78:1.08),at+.09);
        gain.gain.setValueAtTime(.0001,at);gain.gain.exponentialRampToValueAtTime(.085,at+.008);
        gain.gain.exponentialRampToValueAtTime(.0001,at+.15);
        tone.connect(gain);gain.connect(audio.destination);tone.start(at);tone.stop(at+.16);
    }
    return {unlock,cue,close(){audio?.close().catch(()=>{});audio=null;}};
}


// Use native buttons so touch, keyboard and assistive technology work in
// the editor and the offline player. The canvas can be letterboxed.
function questionPanel(canvas,plan,onChoice){
    const doc=canvas.ownerDocument,parent=canvas.parentElement;
    const panel=doc.createElement('div'),message=doc.createElement('div');
    panel.className='count-question';
    panel.setAttribute('role','group');
    panel.setAttribute('aria-label',plan.question);
    message.setAttribute('role','status');
    message.textContent=plan.c.mode==='divide'&&plan.rem?'Choose the whole-number quotient':'Choose an answer';
    panel.style.cssText='position:absolute;z-index:15;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));pointer-events:auto;gap:4%;text-align:center;color:#18304a;font:700 16px "Segoe UI",sans-serif;';
    message.style.cssText='grid-column:1/-1;align-self:center;border-radius:7px;background:#fffdf6;';
    panel.append(message);
    for(const value of exerciseChoices(plan)){
        const button=doc.createElement('button');
        button.type='button';button.textContent=value;
        button.style.cssText='margin:0;padding:1px 3px;min-width:0;width:100%;height:100%;border-radius:10px;background:#164b6c;color:white;font:inherit;line-height:1.05;border:2px solid #79ccc8;cursor:pointer;touch-action:manipulation;';
        button.onclick=event=>{
            event.stopPropagation();
            if(!onChoice(value===plan.correct))return;
            if(value!==plan.correct){
                message.textContent='Try again';message.style.color='#a53822';
                button.style.background='#963e30';
            }
        };
        panel.append(button);
    }
    function fit(){
        const rect=canvas.getBoundingClientRect(),host=parent.getBoundingClientRect();
        const scale=Math.min(rect.width/canvas.width,rect.height/canvas.height);
        const w=canvas.width*scale,h=canvas.height*scale;
        const width=Math.min(w*.84,h*1.72);
        panel.style.width=width+'px';panel.style.height=h*.205+'px';
        panel.style.left=rect.left-host.left+(rect.width-width)/2+'px';
        panel.style.top=rect.top-host.top+(rect.height-h)/2+h*.727+'px';
        panel.style.gridTemplateRows='34% 62%';
        panel.style.fontSize=Math.max(10,Math.min(h*.049,width/(plan.c.display==='digits'?13:34)))+'px';
        message.style.fontSize=Math.max(10,Math.min(h*.04,width/18))+'px';
    }
    parent.append(panel);fit();
    const observer=new ResizeObserver(fit);observer.observe(canvas);observer.observe(parent);
    return ()=>{observer.disconnect();panel.remove();};
}

function mountLesson(canvas,ctx,input){
    const doc=canvas.ownerDocument||document,reduce=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
    const atlas=doc.createElement('canvas'),audio=lessonAudio();
    atlas.width=256;atlas.height=128;
    let panel=null,answered=false,clockShift=0,release=null,retry=null,spoken=null;
    function resetQuestion(){
        panel?.();panel=null;retry?.close();retry=null;
        release?.();release=null;answered=false;clockShift=0;spoken=null;
    }
    function choose(correct){
        if(disposed||!panel||cfg.playbackClock?.isRunning?.()===false)return false;
        retry?.close();retry=null;
        if(!correct){
            if(plan.retry?.length){
                retry=createEffectVoice(plan.c.voice,plan.retry,cfg.onSpeechWarning,cfg.preparedAudioSource);
                retry.update(0);
            }
            return true;
        }
        panel();panel=null;answered=true;
        const now=performance.now();
        clockShift=(cfg.playbackClock?.getTime?.(now)??0)-plan.finish;
        start=now-plan.finish*1000;
        playing=true;paint(plan.finish,true);schedule();
        return true;
    }
    function ask(){
        if(!canvas.parentElement)return;
        playing=false;
        panel=questionPanel(canvas,plan,choose);
        paint(Math.max(0,plan.finish-.001));
        cfg.onQuestion?.();
    }
    function speakHighlight(cue){
        spoken=plan.c.highlight&&!reduce?.matches&&cue.step!=null?{step:cue.step,at:time,seconds:cue.seconds}:null;
    }
    let voice;
    let cfg,plan,geometry,background,objectKey,backgroundKey,ready=false;
    let frame=null,last=-Infinity,time=0,start=0,hidden=null,playing=false,disposed=false;
    let loaded=0,generation=0,lastStep=0,callbacks=[];
    const size=(w,h)=>{
        const capped=calculateCappedSize(w,h);
        if(canvas.width!==capped.width)canvas.width=capped.width;
        if(canvas.height!==capped.height)canvas.height=capped.height;
        geometry=lessonGeometry(plan,canvas.width,canvas.height);
        cfg.onResize?.(canvas);
    };
    function cancel(){if(frame!==null)cancelAnimationFrame(frame);frame=null;}
    function stop(){cancel();playing=false;}
    function paint(t,live=false){
        if(disposed)return;
        time=clamp(t,0,plan.duration);
        if(!ready)return;
        const w=canvas.width,h=canvas.height;
        ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
        ctx.clearRect(0,0,w,h);
        if(background)ctx.drawImage(background,0,0,w,h);
        else if(cfg.layerPlacement!=='foreground'){ctx.fillStyle='#254766';ctx.fillRect(0,0,w,h);}
        if(live)voice?.update(time);
        const focus=spoken&&time>=spoken.at&&time<spoken.at+spoken.seconds?
            {step:spoken.step,strength:Math.sin(Math.PI*(time-spoken.at)/spoken.seconds)}:null;
        const state=renderLesson(ctx,atlas,plan,geometry,time,w,h,focus,!!panel,answered);
        ctx.restore();
        if(live&&plan.c.sound&&state.landed===lastStep+1&&!doc.hidden&&!reduce?.matches)audio.cue(state.landed-1,plan.take);
        lastStep=state.landed;
        cfg.onLessonTime?.(time,playing);
    }
    function schedule(){
        if(!disposed&&ready&&playing&&!doc.hidden&&frame===null)frame=requestAnimationFrame(tick);
    }
    function tick(now){
        frame=null;
        if(disposed||doc.hidden||!playing)return;
        const seconds=cfg.playbackClock?.getTime?cfg.playbackClock.getTime(now)-clockShift:(now-start)/1000;
        if(cfg.playbackClock?.isRunning?.()===false){voice?.pause();schedule();return;}
        const reduced=reduce?.matches&&!cfg.lessonPreview&&plan.c.interactive;
        if(reduced&&!answered&&time===0)paint(Math.max(0,plan.finish-.001));
        if(plan.c.interactive&&!answered&&canvas.parentElement&&seconds>=plan.finish){
            voice?.update(Math.max(0,plan.finish-.001));
            if(voice?.busy()){schedule();return;}
            ask();return;
        }
        if(seconds>=plan.duration){
            if(answered&&voice?.busy()){schedule();return;}
            stop();paint(plan.duration);voice?.reset();release?.();release=null;return;
        }
        if(reduced&&!answered)voice?.update(seconds);
        else if(seconds>=0&&now-last>=1000/TARGET_FPS-.5&&time!==seconds){last=now;paint(seconds,true);}
        schedule();
    }
    function play(offset=0){
        if(disposed)return;
        cancel();
        if(panel||!offset||offset!==time){resetQuestion();voice?.reset(offset);}
        if(plan.c.interactive&&canvas.parentElement&&!release)release=cfg.playbackClock?.holdForAnswer?.();
        const fixed=reduce?.matches&&!cfg.lessonPreview&&!plan.c.interactive;
        playing=!fixed;
        start=performance.now()-offset*1000+(cfg.playbackStartDelayMs||0);
        last=-Infinity;
        if(plan.c.sound&&playing)audio.unlock();
        paint(fixed?plan.duration:offset);schedule();
    }
    function clearPending(){
        generation++;
        for(const image of callbacks)image.onload=image.onerror=null;
        callbacks=[];
    }
    function load(bg,item){
        clearPending();ready=false;loaded=0;
        const token=generation;
        backgroundKey=bg;objectKey=item;
        background=null;
        size(1280,720);
        ctx.clearRect(0,0,canvas.width,canvas.height);
        const g=atlas.getContext('2d');g.clearRect(0,0,256,128);
        function finish(){
            if(++loaded<2)return;
            callbacks=[];ready=true;
            // Cache the second color once, including for a custom item image.
            g.save();g.filter='hue-rotate(105deg)';g.drawImage(atlas,0,0,128,128,128,0,128,128);g.restore();
            if(playing&&!cfg.playbackClock)start=performance.now()-time*1000+(cfg.playbackStartDelayMs||0);
            paint(time);schedule();
        }
        function acquire(source,consume){
            if(!source){consume(null);finish();return;}
            const {image,isPreloaded}=createEffectImage(cfg,source);
            function complete(){
                if(disposed||token!==generation)return;
                if(image&&!isPreloaded)image.onload=image.onerror=null;
                consume(image&&(image.naturalWidth||image.width)&&(image.naturalHeight||image.height)?image:null);
                finish();
            }
            if(!image||isPreloaded)complete();
            else {callbacks.push(image);image.onload=image.onerror=complete;image.src=source;}
        }
        acquire(bg,image=>{
            if(image){
                size(image.naturalWidth||image.width,image.naturalHeight||image.height);
                background=doc.createElement('canvas');background.width=canvas.width;background.height=canvas.height;
                background.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
            }
        });
        acquire(item,image=>{
            if(!image){
                illustrate(g,plan.c.object);
                if(plan.c.object==='custom')cfg.onLessonWarning?.('Choose an item image. Apples are shown until it is available.');
                return;
            }
            const w=image.naturalWidth||image.width,h=image.naturalHeight||image.height,scale=122/Math.max(w,h);
            g.drawImage(image,(128-w*scale)/2,(128-h*scale)/2,w*scale,h*scale);
        });
    }
    function restart(next){
        if(disposed)return;
        stop();resetQuestion();voice?.close();cfg={...cfg,...next};plan=lessonPlan(cfg.lesson);
        voice=plan.c.voice?createEffectVoice(plan.c.voice,plan.cues,cfg.onSpeechWarning,cfg.preparedAudioSource,speakHighlight):null;
        const bg=cfg.layerPlacement==='foreground'?'':cfg.imgSrc||cfg.layerImageSrc||'';
        const item=plan.c.object==='custom'?(cfg.imgSrc2||''):'';
        const key=item||plan.c.object;
        const reload=backgroundKey!==bg||objectKey!==key||!ready;
        time=0;lastStep=0;
        if(reload){load(bg,item);objectKey=key;}
        else geometry=lessonGeometry(plan,canvas.width,canvas.height);
        if(cfg.lessonPreview||cfg.editorPreview)paint(plan.duration);
        else play();
    }
    function visibility(){
        if(doc.hidden){hidden=performance.now();cancel();voice?.pause();}
        else {if(hidden!==null)start+=performance.now()-hidden;hidden=null;schedule();}
    }
    function motion(){if(reduce.matches&&!plan.c.interactive){stop();voice?.reset();paint(plan.duration);}}
    doc.addEventListener('visibilitychange',visibility);reduce?.addEventListener?.('change',motion);
    function cleanup(){
        if(disposed)return;
        disposed=true;stop();resetQuestion();clearPending();audio.close();voice?.close();
        doc.removeEventListener('visibilitychange',visibility);reduce?.removeEventListener?.('change',motion);
        atlas.width=atlas.height=1;cfg=plan=geometry=background=null;
        ctx.clearRect(0,0,canvas.width,canvas.height);
    }
    cleanup.restart=restart;
    cleanup.play=play;
    cleanup.pause=()=>{stop();voice?.pause();paint(time);};
    cleanup.seek=t=>{stop();resetQuestion();voice?.reset(t);paint(t);};
    cleanup.ask=()=>{cleanup.seek(Math.max(0,plan.finish-.001));ask();};
    cleanup.showState=state=>cleanup.seek(state==='initial'?0:plan.duration);
    restart(input);
    return cleanup;
}

export function mount(canvas, ctx, config) {
    if(config?.lesson)return mountLesson(canvas,ctx,config);
    let cfg = normalizeConfig(config), disposed = false, generation = 0;
    let frame = null, timer = null, start = 0, pausedAt = null, lastPaint = -Infinity;
    let plan = [], total = 0, previewState = null;
    let background = null, atlas = null, pending = [], sources = '', loading = false;
    const owner = canvas.ownerDocument || document;
    const motion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
    function stop() {
        if (frame !== null) cancelAnimationFrame(frame);
        if (timer !== null) clearTimeout(timer);
        frame = timer = null;
    }
    function releasePending() {
        generation++;
        for (const img of pending) img.onload = img.onerror = null;
        pending = [];
    }
    function releaseSurface(surface) { if (surface) surface.width = surface.height = 1; }
    function surface(w, h) {
        const s = owner.createElement('canvas'); s.width = w; s.height = h; return s;
    }
    function resize(w, h) {
        const size = calculateCappedSize(w, h);
        if (canvas.width !== size.width) canvas.width = size.width;
        if (canvas.height !== size.height) canvas.height = size.height;
        cfg.onResize?.(canvas);
    }
    function makeAtlas(image) {
        releaseSurface(atlas); atlas = surface(768, 128);
        const a = atlas.getContext('2d');
        const colors = ['#ff795e', '#f9c74f', '#51c9df', '#b394f6', '#f381b1', '#75d6a0'];
        for (let i = 0; i < 6; i++) {
            if (image && i > 0) {
                a.drawImage(atlas, 0, 0, 128, 128, i * 128, 0, 128, 128);
            } else if (image) {
                const ratio = Math.min(120 / (image.naturalWidth || image.width), 120 / (image.naturalHeight || image.height));
                const w = (image.naturalWidth || image.width) * ratio, h = (image.naturalHeight || image.height) * ratio;
                a.drawImage(image, i * 128 + (128 - w) / 2, (128 - h) / 2, w, h);
            } else {
                a.fillStyle = colors[i]; a.fillRect(i * 128 + 6, 6, 116, 116);
                a.fillStyle = '#ffffff66'; a.fillRect(i * 128 + 15, 15, 98, 7);
                a.fillStyle = '#00000022'; a.fillRect(i * 128 + 15, 106, 98, 7);
            }
        }
    }
    function draw(elapsed) {
        ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        if (background) ctx.drawImage(background, 0, 0, canvas.width, canvas.height);
        // A transparent initial state is a valid first paint for the player's readiness gate.
        if (!loading && !background) { ctx.globalAlpha = 0; ctx.fillRect(0, 0, 1, 1); }
        const final = elapsed >= total;
        const action = cfg.duration / cfg.speed, step = (cfg.duration + cfg.gap) / cfg.speed;
        ctx.globalAlpha = cfg.opacity;
        if (atlas && !(final && cfg.finalState === 'hidden')) {
            for (let i = 0; i < plan.length; i++) {
                const item = plan[i], local = elapsed - i * step;
                if (local < 0 && cfg.initialState === 'hidden') continue;
                const t = clamp(local / action, 0, 1), p = ease(t, cfg.easing);
                const x = item.fromX + (item.x - item.fromX) * p;
                const y = item.fromY + (item.y - item.fromY) * p - Math.sin(Math.PI * p) * cfg.arc / 100 * canvas.height * 0.65;
                ctx.drawImage(atlas, item.sprite * 128, 0, 128, 128, x - item.size / 2, y - item.size / 2, item.size, item.size);
            }
        }
        ctx.restore();
    }
    function wake() { timer = null; schedule(); }
    function schedule() {
        if (disposed || loading || owner.hidden || motion?.matches || previewState || frame !== null || timer !== null) return;
        const elapsed = (performance.now() - start) / 1000;
        if (elapsed >= total) { draw(total); return; }
        const step = (cfg.duration + cfg.gap) / cfg.speed;
        const action = cfg.duration / cfg.speed;
        if (elapsed < 0) { timer = setTimeout(wake, -elapsed * 1000); return; }
        const local = elapsed % step;
        if (local >= action && cfg.gap > 0) {
            draw(elapsed);
            timer = setTimeout(wake, (step - local) * 1000); return;
        }
        frame = requestAnimationFrame(tick);
    }
    function tick(timestamp) {
        frame = null;
        if (disposed || owner.hidden) return;
        const elapsed = (timestamp - start) / 1000;
        if (timestamp - lastPaint >= 1000 / TARGET_FPS || elapsed >= total) {
            draw(elapsed); lastPaint = timestamp;
        }
        schedule();
    }
    function cycle() {
        stop();
        plan = buildPlan(canvas.width, canvas.height, cfg);
        total = (cfg.count * cfg.duration + (cfg.count - 1) * cfg.gap) / cfg.speed;
        start = performance.now() + cfg.startDelay * 1000 + cfg.playbackStartDelayMs;
        pausedAt = owner.hidden ? performance.now() : null; lastPaint = -Infinity;
        draw(motion?.matches || previewState === 'final' ? total : -1);
        schedule();
    }
    function loadMedia() {
        stop(); releasePending(); loading = true;
        releaseSurface(background); background = null;
        const bgSource = cfg.imgSrc || cfg.layerImageSrc;
        const itemSource = cfg.imgSrc2 || (cfg.layerPlacement === 'foreground' ? bgSource : '');
        const backgroundSource = cfg.layerPlacement === 'foreground' ? '' : bgSource;
        sources = JSON.stringify([backgroundSource, itemSource]);
        resize(canvas.width > 320 ? canvas.width : 1920, canvas.width > 320 ? canvas.height : 1080);
        makeAtlas(null); draw(-1);
        const token = generation;
        let remaining = 2;
        function ready() {
            if (disposed || token !== generation) return;
            if (--remaining === 0) { loading = false; pending = []; cycle(); }
        }
        function acquire(source, consume) {
            if (!source) { ready(); return; }
            const resource = createEffectImage(cfg, source), image = resource.image;
            function loaded() {
                if (disposed || token !== generation) return;
                if (!resource.isPreloaded && image) image.onload = image.onerror = null;
                if (image && (image.naturalWidth || image.width) && (image.naturalHeight || image.height)) consume(image);
                ready();
            }
            if (resource.isPreloaded) loaded();
            else if (image) {
                pending.push(image); image.onload = loaded;
                image.onerror = () => { if (disposed || token !== generation) return; image.onload = image.onerror = null; ready(); };
                image.src = source;
            } else ready();
        }
        function cacheBackground(image) {
            resize(image.naturalWidth || image.width, image.naturalHeight || image.height);
            background = surface(canvas.width, canvas.height);
            background.getContext('2d').drawImage(image, 0, 0, background.width, background.height);
        }
        if (backgroundSource && backgroundSource === itemSource) {
            // The maker may use one image for both roles: acquire/decode it only once.
            acquire(backgroundSource, image => { cacheBackground(image); makeAtlas(image); });
            ready();
        } else {
            acquire(backgroundSource, cacheBackground);
            acquire(itemSource, makeAtlas);
        }
    }
    function restart(nextConfig) {
        if (disposed) return;
        cfg = normalizeConfig({ ...cfg, ...nextConfig }); previewState = null;
        const bg = cfg.imgSrc || cfg.layerImageSrc;
        const nextSources = JSON.stringify([cfg.layerPlacement === 'foreground' ? '' : bg,
            cfg.imgSrc2 || (cfg.layerPlacement === 'foreground' ? bg : '')]);
        if (sources !== nextSources) loadMedia();
        else if (!loading) cycle();
    }
    function visibility() {
        if (disposed) return;
        if (owner.hidden) { pausedAt = performance.now(); stop(); }
        else { if (pausedAt !== null) start += performance.now() - pausedAt; pausedAt = null; schedule(); }
    }
    function reducedMotion() { if (!disposed) cycle(); }
    owner.addEventListener('visibilitychange', visibility);
    motion?.addEventListener?.('change', reducedMotion);
    loadMedia();
    function cleanup() {
        if (disposed) return;
        disposed = true; stop(); releasePending();
        owner.removeEventListener('visibilitychange', visibility);
        motion?.removeEventListener?.('change', reducedMotion);
        releaseSurface(background); releaseSurface(atlas); background = atlas = null; plan = [];
        cfg = null;
        ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.restore();
    }
    cleanup.restart = restart;
    cleanup.showState = state => {
        if (disposed) return;
        stop(); previewState = state === 'initial' ? 'initial' : 'final';
        if (loading) return; // cycle() will draw this snapshot after the current media is ready.
        draw(previewState === 'final' ? total : -1);
    };
    return cleanup;
}
