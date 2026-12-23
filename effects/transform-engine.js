// effects/transform-engine.js

import { createEffectImage, mountPlannerTimedEffect, plannerEffectDuration } from './effect-media.js';

// Shared by playback and the maker's handles, in intrinsic stage coordinates.
export function transformGeometry(cfg, stageW, stageH, imageW = 1, imageH = 1) {
    const anchors = { 'top-left': [0, 0], top: [.5, 0], 'top-right': [1, 0],
        left: [0, .5], center: [.5, .5], right: [1, .5],
        'bottom-left': [0, 1], bottom: [.5, 1], 'bottom-right': [1, 1] };
    const scale = Math.max(.01, Number(cfg.scale) || 1);
    const boxW = Math.max(1, stageW * Math.min(300, Math.max(1, Number(cfg.width) || 0)) / 100 * scale);
    const boxH = Math.max(1, stageH * Math.min(300, Math.max(1, Number(cfg.height) || 0)) / 100 * scale);
    const posX = stageW * (Number(cfg.x) || 0) / 100;
    const posY = stageH * (Number(cfg.y) || 0) / 100;
    const angle = (Number(cfg.rotation) || 0) * Math.PI / 180;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const flipX = cfg.flipX ? -1 : 1, flipY = cfg.flipY ? -1 : 1;
    const vector = (x, y) => ({ x: cos * x * flipX - sin * y * flipY, y: sin * x * flipX + cos * y * flipY });
    const ratio = Math.min(boxW / imageW, boxH / imageH);
    const visibleW = cfg.fit === 'contain' ? imageW * ratio : boxW;
    const visibleH = cfg.fit === 'contain' ? imageH * ratio : boxH;
    const left = (boxW - visibleW) / 2, top = (boxH - visibleH) / 2;
    // Named anchors in older effects refer to the whole fit box, including
    // padding. A dragged anchor follows the visible image when the box changes.
    const anchor = cfg.anchor;
    let [anchorX, anchorY] = typeof anchor === 'string' && Object.hasOwn(anchors, anchor)
        ? anchors[anchor] : anchors.center;
    if (Number.isFinite(anchor?.x) && Number.isFinite(anchor?.y)) {
        anchorX = (left + visibleW * Math.max(0, Math.min(1, anchor.x))) / boxW;
        anchorY = (top + visibleH * Math.max(0, Math.min(1, anchor.y))) / boxH;
    }
    const point = (x, y) => { const p = vector(x - boxW * anchorX, y - boxH * anchorY); return { x: posX + p.x, y: posY + p.y }; };
    const corners = [[left, top], [left + visibleW, top], [left + visibleW, top + visibleH], [left, top + visibleH]].map(([x, y]) => point(x, y));
    return { boxW, boxH, anchorX, anchorY, posX, posY, corners, visibleW, visibleH, left, top };
}

export function resizeTransform(config, geometry, corner, dx, dy, stageW, stageH) {
    const fixed = geometry.corners[(corner + 2) % 4];
    const moving = geometry.corners[corner];
    const vx = moving.x - fixed.x, vy = moving.y - fixed.y;
    const requested = 1 + (dx * vx + dy * vy) / (vx * vx + vy * vy);
    const factor = Math.max(Math.max(1 / config.width, 1 / config.height),
        Math.min(Math.min(300 / config.width, 300 / config.height), requested));
    return { width: config.width * factor, height: config.height * factor,
        x: (fixed.x + (geometry.posX - fixed.x) * factor) / stageW * 100,
        y: (fixed.y + (geometry.posY - fixed.y) * factor) / stageH * 100 };
}

const hexColor = (value, fallback) => /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
let filterId = 0;

// A local file may be drawable but not readable by getImageData. In that
// case the browser can apply the same color-distance mask as an SVG filter.
// The source remains protected and the filter has no external resources.
function filterLocalImage(surface, color, threshold, softness) {
    const doc = surface.ownerDocument;
    const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const add = (parent, tag, attrs) => {
        const node = doc.createElementNS(svg.namespaceURI, tag);
        for (const [key,value] of Object.entries(attrs)) node.setAttribute(key, value);
        parent.appendChild(node);
        return node;
    };
    svg.style.cssText = 'position:absolute;width:0;height:0;pointer-events:none';
    const id = 'transform-key-' + (++filterId);
    const filter = add(svg,'filter',{id,'color-interpolation-filters':'sRGB'});
    add(filter,'feFlood',{'flood-color':color,result:'solid'});
    add(filter,'feBlend',{in:'SourceGraphic',in2:'solid',mode:'difference'});
    const square = add(filter,'feComponentTransfer',{});
    for (const channel of 'RGB') add(square,'feFunc'+channel,{type:'gamma',amplitude:1,exponent:2,offset:0});
    const gain = 255**2 / ((threshold + Math.max(1,softness))**2 - threshold**2);
    add(filter,'feColorMatrix',{type:'matrix',values:
        '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  ' + [gain,gain,gain,0,-gain*(threshold/255)**2].join(' ')});
    add(filter,'feComposite',{in:'SourceGraphic',operator:'in'});
    doc.body.appendChild(svg);
    try {
        const g = surface.getContext('2d');
        g.save();
        g.globalCompositeOperation = 'copy';
        g.filter = 'url(#' + id + ')';
        g.drawImage(surface,0,0);
        g.restore();
    } finally { svg.remove(); }
}

function removeSolidColor(surface, color, threshold, softness) {
    const g = surface.getContext('2d');
    let pixels;
    try { pixels = g.getImageData(0,0,surface.width,surface.height); }
    catch { filterLocalImage(surface, color, threshold, softness); return; }
    const data = pixels.data, rgb = parseInt(color.slice(1),16);
    const r = rgb>>16, green = (rgb>>8)&255, b = rgb&255;
    const low = threshold**2, high = (threshold + Math.max(1,softness))**2;
    for (let i=0; i<data.length; i+=4) {
        const distance = (data[i]-r)**2 + (data[i+1]-green)**2 + (data[i+2]-b)**2;
        if (distance < high) data[i+3] *= Math.max(0,(distance-low)/(high-low));
    }
    g.putImageData(pixels,0,0);
}

function plannerUntimedMount(canvas, ctx, config) {
    let active = true;
    let img = null;
    let imgReady = false, cached = null;

    const cfg = {
        imgSrc: '',
        stageWidth: 1920,
        stageHeight: 1080,

        x: 50,
        y: 50,
        width: 100,
        height: 100,
        scale: 1,
        opacity: 1,
        rotation: 0,
        anchor: 'center',
        fit: 'contain',

        flipX: false,
        flipY: false,
        brightness: 1,
        contrast: 1,
        saturation: 1,
        blur: 0,

        shadowDistance:18, shadowAngle:45, shadowDarkness:.45, shadowSoftness:22,
        outlineWidth:6, tolerance:32, softness:18,
        ...config
    };
    const imageResource = createEffectImage(cfg, cfg.imgSrc);
    img = imageResource.image;

    canvas.width = Math.max(1, Number(cfg.stageWidth) || 1920);
    canvas.height = Math.max(1, Number(cfg.stageHeight) || 1080);
    if (cfg.onResize) cfg.onResize(canvas);

    if (cfg.imgSrc) {
        const imageReady = () => {
            imgReady = true;
            draw();
        };
        if (imageResource.isPreloaded) {
            imageReady();
        } else {
            if (!String(cfg.imgSrc).startsWith('data:')) img.crossOrigin = 'Anonymous';
            img.onload = imageReady;
            img.src = cfg.imgSrc;
        }
    } else {
        draw();
    }

    function clamp(value, min, max) {
        return Math.min(max, Math.max(min, Number(value) || 0));
    }

    function drawFittedImage(boxW, boxH) {
        if (!imgReady || !img.width || !img.height) return;

        if (cfg.fit === 'stretch') {
            ctx.drawImage(img, 0, 0, boxW, boxH);
            return;
        }

        const imageRatio = img.width / img.height;
        const boxRatio = boxW / boxH;
        const shouldCover = cfg.fit === 'cover';
        let drawW;
        let drawH;

        if ((shouldCover && imageRatio > boxRatio) || (!shouldCover && imageRatio < boxRatio)) {
            drawH = boxH;
            drawW = drawH * imageRatio;
        } else {
            drawW = boxW;
            drawH = drawW / imageRatio;
        }

        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, boxW, boxH);
        ctx.clip();
        ctx.drawImage(img, (boxW - drawW) / 2, (boxH - drawH) / 2, drawW, drawH);
        ctx.restore();
    }

    function discardSurface() {
        if (cached) cached.image.width = cached.image.height = 1;
        cached = null;
    }

    // Work in local image space. Position, rotation, flips, opacity and
    // shadow edits reuse the same bounded cutout and outline.
    function appearance(geometry, filters) {
        const { visibleW:w, visibleH:h, left, top } = geometry;
        const radius = cfg.outline ? clamp(cfg.outlineWidth,1,24) : 0;
        const tint = clamp(cfg.temperature,-1,1);
        const key = JSON.stringify([w,h,cfg.fit,radius,cfg.outlineColor,tint,filters,cfg.removeBackground,
            cfg.keyColor,cfg.tolerance,cfg.softness]);
        if (cached?.key === key) return cached;
        discardSurface();
        const pad = radius ? radius+1 : 0;
        const W=w+2*pad, H=h+2*pad;
        const scale = Math.min(1,4096/Math.max(W,H),Math.sqrt(2073600/(W*H)));
        const make = (width,height) => {
            const c = canvas.ownerDocument.createElement('canvas');
            c.width = Math.max(1,Math.floor(width*scale));
            c.height = Math.max(1,Math.floor(height*scale));
            return c;
        };
        const raw = make(w,h);
        const g = raw.getContext('2d',{willReadFrequently:!!cfg.removeBackground});
        const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
        const crop = Math.max(w/iw,h/ih);
        const sw = cfg.fit==='cover' ? w/crop : iw, sh = cfg.fit==='cover' ? h/crop : ih;
        g.drawImage(img,(iw-sw)/2,(ih-sh)/2,sw,sh,0,0,raw.width,raw.height);
        if (cfg.removeBackground) removeSolidColor(raw,hexColor(cfg.keyColor,'#ffffff'),
            clamp(cfg.tolerance,0,255),clamp(cfg.softness,0,128));
        if (tint) {
            g.globalCompositeOperation='source-atop';
            g.globalAlpha=Math.abs(tint)*.45;
            g.fillStyle=tint>0?'#ff992e':'#419bff';
            g.fillRect(0,0,raw.width,raw.height);
        }
        const surface=make(W,H), dest=surface.getContext('2d');
        const x=pad*surface.width/W, y=pad*surface.height/H;
        const draw = (dx,dy) => dest.drawImage(raw,x+dx,y+dy,surface.width-2*x,surface.height-2*y);
        if (radius) {
            // Dilate a copy of the alpha channel, then color just that mask.
            const count=Math.min(48,Math.max(12,Math.ceil(radius*scale*3)));
            for (let i=0;i<count;i++) {
                const a = 2*Math.PI*i/count;
                draw(Math.cos(a)*radius*scale,Math.sin(a)*radius*scale);
            }
            dest.globalCompositeOperation='source-in';
            dest.fillStyle=hexColor(cfg.outlineColor,'#ffffff');
            dest.fillRect(0,0,surface.width,surface.height);
            dest.globalCompositeOperation='source-over';
        }
        dest.filter=filters;
        draw(0,0);
        raw.width=raw.height=1;
        cached={key,image:surface,x:left-pad,y:top-pad,w:W,h:H};
        return cached;
    }

    function draw() {
        if (!active) return;

        const stageW = canvas.width;
        const stageH = canvas.height;
        const geometry = transformGeometry(cfg, stageW, stageH,
            img?.naturalWidth || img?.width || 1, img?.naturalHeight || img?.height || 1);

        const { boxW, boxH, anchorX, anchorY, posX, posY } = geometry;
        ctx.clearRect(0, 0, stageW, stageH);
        ctx.save();
        ctx.globalAlpha = clamp(cfg.opacity, 0, 1);
        const filters = [
            ...(cfg.grayscale ? ['grayscale('+clamp(cfg.grayscale,0,1)+')'] : []),
            ...(cfg.sepia ? ['sepia('+clamp(cfg.sepia,0,1)+')'] : []),
            `brightness(${Math.max(0, Number(cfg.brightness) || 0)})`,
            `contrast(${Math.max(0, Number(cfg.contrast) || 0)})`,
            `saturate(${Math.max(0, Number(cfg.saturation) || 0)})`,
            'blur('+clamp(cfg.blur,0,40)+'px)'
        ].join(' ');

        ctx.translate(posX, posY);
        ctx.rotate((Number(cfg.rotation) || 0) * Math.PI / 180);
        ctx.scale(cfg.flipX ? -1 : 1, cfg.flipY ? -1 : 1);
        ctx.translate(-boxW * anchorX, -boxH * anchorY);
        if (imgReady && (cfg.removeBackground || cfg.outline || cfg.shadow || cfg.temperature)) {
            const item=appearance(geometry,filters);
            if (cfg.shadow) {
                const angle=clamp(cfg.shadowAngle,-180,180)*Math.PI/180;
                const distance=clamp(cfg.shadowDistance,0,200);
                ctx.shadowColor='rgba(0,0,0,'+clamp(cfg.shadowDarkness,0,1)+')';
                ctx.shadowBlur=clamp(cfg.shadowSoftness,0,100);
                ctx.shadowOffsetX=distance*Math.cos(angle);
                ctx.shadowOffsetY=distance*Math.sin(angle);
            }
            ctx.drawImage(item.image,item.x,item.y,item.w,item.h);
        } else {
            ctx.filter=filters;
            drawFittedImage(boxW, boxH);
        }
        ctx.restore();
    }

    const cleanup = () => {
        active = false;
        discardSurface();
        if (!imageResource.isPreloaded && img) img.onload = null;
    };
    cleanup.update = changes => { Object.assign(cfg, changes); draw(); };
    return cleanup;
}

export function mount(canvas, ctx, config) {
    return mountPlannerTimedEffect(plannerUntimedMount, canvas, ctx, config);
}
