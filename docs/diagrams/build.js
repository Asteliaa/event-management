// Построение диаграмм пояснительной записки: из одного описания получаются
// исходник draw.io (*.drawio, открывается и правится в draw.io) и SVG, из которого
// headless Chrome делает PNG; в PNG записывается разрешение 300 dpi.
// Запуск: node docs/diagrams/build.js  (путь к Chrome – переменная CHROME)
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const os = require('os');
const { execFileSync } = require('child_process');

const OUT = __dirname;
const FONT = 'Arial';
const SCALE = 300 / 96; // 1 логический пиксель = 1/96 дюйма; PNG – 300 точек на дюйм
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const COLORS = {
    blue: ['#dae8fc', '#6c8ebf'], green: ['#d5e8d4', '#82b366'], yellow: ['#fff2cc', '#d6b656'],
    orange: ['#ffe6cc', '#d79b00'], red: ['#f8cecc', '#b85450'], purple: ['#e1d5e7', '#9673a6'],
    gray: ['#f5f5f5', '#666666'], white: ['#ffffff', '#000000']
};

// ---------- модель ----------
function diagram(name, title, W, H) {
    const d = { name, title, W, H, cells: [], byId: {} };
    d.node = (n) => { d.cells.push({ kind: 'node', ...n }); if (n.id) d.byId[n.id] = d.cells.at(-1); return d.cells.at(-1); };
    d.edge = (e) => { d.cells.push({ kind: 'edge', ...e }); return d.cells.at(-1); };
    return d;
}
const center = (n) => [n.x + n.w / 2, n.y + n.h / 2];

// Точка выхода линии из фигуры по направлению к точке p
function clip(n, p) {
    const [cx, cy] = center(n);
    const dx = p[0] - cx;
    const dy = p[1] - cy;
    if (!dx && !dy) return [cx, cy];
    let t;
    if (n.type === 'ellipse') t = 1 / Math.sqrt((dx / (n.w / 2)) ** 2 + (dy / (n.h / 2)) ** 2);
    else t = Math.min(dx ? (n.w / 2) / Math.abs(dx) : Infinity, dy ? (n.h / 2) / Math.abs(dy) : Infinity);
    return [cx + dx * t, cy + dy * t];
}

// Линия между фигурами: прямая по вертикали или горизонтали, если проекции перекрываются, иначе по центрам.
// shift – сдвиг параллельной линии (две связи между одной парой)
function link(a, b, shift = 0) {
    const ox = [Math.max(a.x, b.x), Math.min(a.x + a.w, b.x + b.w)];
    const oy = [Math.max(a.y, b.y), Math.min(a.y + a.h, b.y + b.h)];
    if (ox[1] - ox[0] > 30) {
        const x = (ox[0] + ox[1]) / 2 + shift;
        return a.y < b.y ? [[x, a.y + a.h], [x, b.y]] : [[x, a.y], [x, b.y + b.h]];
    }
    if (oy[1] - oy[0] > 30) {
        const y = (oy[0] + oy[1]) / 2 + shift;
        return a.x < b.x ? [[a.x + a.w, y], [b.x, y]] : [[a.x, y], [b.x + b.w, y]];
    }
    const ca = center(a);
    const cb = center(b);
    return [clip(a, cb), clip(b, ca)];
}

// ---------- текст ----------
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// строка подписи: 'текст', '*жирный*', '_курсив_'
const parseLine = (l) => {
    if (/^\*.*\*$/.test(l)) return { t: l.slice(1, -1), b: true };
    if (/^_.*_$/.test(l)) return { t: l.slice(1, -1), i: true };
    return { t: l };
};
const linesOf = (label) => (label ? String(label).split('\n').map(parseLine) : []);
const htmlLabel = (label) => linesOf(label)
    .map((l) => (l.b ? `<b>${esc(l.t)}</b>` : l.i ? `<i>${esc(l.t)}</i>` : esc(l.t))).join('<br>');

function svgText(label, x, y, { size = 14, anchor = 'middle', color = '#000', valign = 'middle', halo = false } = {}) {
    const lines = linesOf(label);
    const lh = size * 1.25;
    const y0 = valign === 'middle' ? y - ((lines.length - 1) * lh) / 2 : y + size * 0.5;
    return lines.map((l, i) => `<text x="${x}" y="${y0 + i * lh}" font-family="${FONT}" font-size="${size}" `
        + `text-anchor="${anchor}" dominant-baseline="central" fill="${color}"${halo ? ' stroke="#fff" stroke-width="4" stroke-linejoin="round" paint-order="stroke"' : ''}`
        + `${l.b ? ' font-weight="bold"' : ''}${l.i ? ' font-style="italic"' : ''}>${esc(l.t)}</text>`).join('');
}

// ---------- SVG ----------
const MARKERS = {
    block: '<path d="M10,-5 L24,0 L10,5 z" fill="#000"/>',
    open: '<path d="M12,-6 L24,0 L12,6" fill="none" stroke="#000" stroke-width="1.3"/>',
    triangle: '<path d="M6,-8 L24,0 L6,8 z" fill="#fff" stroke="#000" stroke-width="1.3"/>',
    ERmandOne: '<path d="M14,-7 V7 M19,-7 V7" stroke="#000" stroke-width="1.3"/>',
    ERone: '<path d="M17,-7 V7" stroke="#000" stroke-width="1.3"/>',
    ERmany: '<path d="M12,0 L24,-7 M12,0 L24,7" stroke="#000" stroke-width="1.3" fill="none"/>',
    ERoneToMany: '<path d="M12,0 L24,-7 M12,0 L24,7 M8,-7 V7" stroke="#000" stroke-width="1.3" fill="none"/>',
    ERzeroToMany: '<path d="M12,0 L24,-7 M12,0 L24,7" stroke="#000" stroke-width="1.3" fill="none"/><circle cx="5" cy="0" r="4.5" fill="#fff" stroke="#000" stroke-width="1.3"/>',
    ERzeroToOne: '<path d="M17,-7 V7" stroke="#000" stroke-width="1.3"/><circle cx="7" cy="0" r="4.5" fill="#fff" stroke="#000" stroke-width="1.3"/>'
};
const markerDefs = Object.entries(MARKERS).map(([k, body]) =>
    `<marker id="m-${k}" viewBox="-2 -10 28 20" refX="24" refY="0" markerWidth="28" markerHeight="20" markerUnits="userSpaceOnUse" orient="auto-start-reverse">${body}</marker>`).join('');

function svgNode(n) {
    const [fill, stroke] = COLORS[n.color || 'white'];
    const size = n.size || 14;
    const sw = n.strokeWidth || 1.3;
    const [cx, cy] = center(n);
    switch (n.type) {
    case 'box':
        return `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="${n.rounded === false ? 0 : 8}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${n.dashed ? ' stroke-dasharray="6 4"' : ''}/>`
            + svgText(n.label, cx, cy, { size });
    case 'frame':
        return `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" fill="${n.color ? fill : 'none'}" stroke="${stroke}" stroke-width="${sw}"${n.dashed ? ' stroke-dasharray="8 5"' : ''}/>`
            + svgText(n.label, n.x + 10, n.y + 8, { size, anchor: 'start', valign: 'top' });
    case 'ellipse':
        return `<ellipse cx="${cx}" cy="${cy}" rx="${n.w / 2}" ry="${n.h / 2}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`
            + svgText(n.label, cx, cy, { size });
    case 'rhombus':
        return `<polygon points="${cx},${n.y} ${n.x + n.w},${cy} ${cx},${n.y + n.h} ${n.x},${cy}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`
            + svgText(n.label, cx, cy, { size });
    case 'actor': {
        const hx = cx;
        const r = n.w * 0.22;
        const top = n.y;
        const neck = top + 2 * r;
        const hip = n.y + n.h * 0.62;
        return `<g fill="none" stroke="#000" stroke-width="1.5"><circle cx="${hx}" cy="${top + r}" r="${r}" fill="#fff"/>`
            + `<path d="M${hx},${neck} V${hip} M${n.x},${neck + n.h * 0.16} H${n.x + n.w} M${hx},${hip} L${n.x + 2},${n.y + n.h} M${hx},${hip} L${n.x + n.w - 2},${n.y + n.h}"/></g>`
            + svgText(n.label, hx, n.y + n.h + 6, { size, valign: 'top' });
    }
    case 'cylinder': {
        const ry = 10;
        return `<path d="M${n.x},${n.y + ry} V${n.y + n.h - ry} A${n.w / 2},${ry} 0 0 0 ${n.x + n.w},${n.y + n.h - ry} V${n.y + ry}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`
            + `<ellipse cx="${cx}" cy="${n.y + ry}" rx="${n.w / 2}" ry="${ry}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`
            + svgText(n.label, cx, cy + ry / 2, { size });
    }
    case 'entity': {
        const rows = n.rows.map((r, i) => {
            const y = n.y + 28 + i * 18 + 9;
            return (r.key ? svgText(`*${r.key}*`, n.x + 6, y, { size: 11, anchor: 'start' }) : '')
                + svgText(r.name, n.x + 44, y, { size: 12, anchor: 'start' })
                + (r.type ? svgText(`_${r.type}_`, n.x + n.w - 6, y, { size: 11, anchor: 'end', color: '#333' }) : '');
        }).join('');
        return `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" fill="#fff" stroke="${stroke}" stroke-width="${sw}"/>`
            + `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="26" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`
            + svgText(`*${n.label}*`, cx, n.y + 13, { size: 13 }) + rows;
    }
    case 'lifeline':
        return `<line x1="${cx}" y1="${n.y + 46}" x2="${cx}" y2="${n.y + n.h}" stroke="#555" stroke-width="1.2" stroke-dasharray="6 4"/>`
            + `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="46" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`
            + svgText(n.label, cx, n.y + 23, { size: 13 });
    case 'activation':
        return `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" fill="#fff" stroke="#000" stroke-width="1.2"/>`;
    case 'fragment':
        return `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" fill="none" stroke="#000" stroke-width="1.2"/>`
            + `<path d="M${n.x},${n.y + 20} H${n.x + 40} L${n.x + 48},${n.y + 12} V${n.y} H${n.x}" fill="#fff" stroke="#000" stroke-width="1.2"/>`
            + svgText(`*${n.label}*`, n.x + 22, n.y + 10, { size: 12 });
    case 'hline':
        return `<line x1="${n.x}" y1="${cy}" x2="${n.x + n.w}" y2="${cy}" stroke="#000" stroke-width="1.1" stroke-dasharray="6 4"/>`;
    case 'text':
        return (n.bg ? `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" fill="#fff"/>` : '')
            + svgText(n.label, n.align === 'left' ? n.x + 2 : cx, cy, { size, anchor: n.align === 'left' ? 'start' : 'middle', color: n.fontColor || '#000' });
    default:
        throw new Error(`неизвестный тип ${n.type}`);
    }
}

function svgEdge(e) {
    const d = e.pts.map((p, i) => `${i ? 'L' : 'M'}${p[0]},${p[1]}`).join(' ');
    const m = (k) => (k && k !== 'none' ? `url(#m-${k})` : 'none');
    return `<path d="${d}" fill="none" stroke="#000" stroke-width="1.3"${e.dashed ? ' stroke-dasharray="7 4"' : ''} marker-end="${m(e.end)}" marker-start="${m(e.start)}"/>`;
}

function toSvg(d) {
    const body = d.cells.map((c) => (c.kind === 'node' ? svgNode(c) : svgEdge(c))).join('\n');
    // подписи связей – поверх линий
    const labels = d.cells.filter((c) => c.kind === 'edge' && c.label).map((e) => {
        const size = e.size || 12;
        const lines = linesOf(e.label);
        const w = Math.max(...lines.map((l) => l.t.length)) * size * 0.55 + 6;
        const h = lines.length * size * 1.25 + 2;
        const [x, y] = e.lpos;
        return (e.lbg === false ? '' : `<rect x="${x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" fill="#fff"/>`) + svgText(e.label, x, y, { size, halo: e.lbg === false });
    }).join('\n');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${d.W}" height="${d.H}" viewBox="0 0 ${d.W} ${d.H}">`
        + `<defs>${markerDefs}</defs><rect width="100%" height="100%" fill="#fff"/>\n${body}\n${labels}</svg>\n`;
}

// ---------- draw.io ----------
function drawioStyle(n) {
    const [fill, stroke] = COLORS[n.color || 'white'];
    const base = `html=1;whiteSpace=wrap;fontFamily=${FONT};fontSize=${n.size || 14};fillColor=${fill};strokeColor=${stroke};`;
    switch (n.type) {
    case 'box': return `rounded=${n.rounded === false ? 0 : 1};arcSize=6;absoluteArcSize=1;${n.dashed ? 'dashed=1;' : ''}${base}`;
    case 'frame': return `rounded=0;${n.dashed ? 'dashed=1;' : ''}verticalAlign=top;align=left;spacingLeft=8;${base}${n.color ? '' : 'fillColor=none;'}`;
    case 'ellipse': return `ellipse;${base}`;
    case 'rhombus': return `rhombus;${base}`;
    case 'actor': return `shape=umlActor;verticalLabelPosition=bottom;verticalAlign=top;outlineConnect=0;${base}fillColor=#ffffff;strokeColor=#000000;`;
    case 'cylinder': return `shape=cylinder3;boundedLbl=1;backgroundOutline=1;size=10;${base}`;
    case 'entity': return `swimlane;fontStyle=1;childLayout=stackLayout;horizontal=1;startSize=26;horizontalStack=0;resizeParent=1;resizeParentMax=0;resizeLast=0;collapsible=0;marginBottom=0;${base}fontSize=13;swimlaneFillColor=#ffffff;`;
    case 'lifeline': return `shape=umlLifeline;perimeter=lifelinePerimeter;container=0;collapsible=0;recursiveResize=0;outlineConnect=0;size=46;${base}fontSize=13;`;
    case 'activation': return 'html=1;points=[];perimeter=orthogonalPerimeter;outlineConnect=0;fillColor=#ffffff;strokeColor=#000000;';
    case 'fragment': return `shape=umlFrame;pointerEvents=0;width=48;height=20;fontStyle=1;${base}fontSize=12;fillColor=none;strokeColor=#000000;`;
    case 'hline': return 'line;strokeWidth=1;dashed=1;html=1;fillColor=none;strokeColor=#000000;';
    case 'text': return `text;html=1;fontFamily=${FONT};fontSize=${n.size || 14};align=${n.align === 'left' ? 'left' : 'center'};verticalAlign=middle;whiteSpace=wrap;${n.bg ? 'labelBackgroundColor=#ffffff;' : ''}${n.fontColor ? `fontColor=${n.fontColor};` : ''}`;
    default: throw new Error(n.type);
    }
}

function toDrawio(d) {
    const cells = [];
    let next = 2;
    const id = () => `c${next++}`;
    const geo = (x, y, w, h) => `<mxGeometry x="${x}" y="${y}" width="${w}" height="${h}" as="geometry"/>`;
    for (const c of d.cells) {
        if (c.kind === 'node') {
            const cid = id();
            const value = c.type === 'entity' ? esc(c.label) : esc(htmlLabel(c.label));
            cells.push(`<mxCell id="${cid}" value="${value}" style="${esc(drawioStyle(c))}" vertex="1" parent="1">${geo(c.x, c.y, c.w, c.h)}</mxCell>`);
            if (c.type === 'entity') {
                c.rows.forEach((r, i) => {
                    const v = `${r.key ? `<b>${esc(r.key)}</b>&nbsp;&nbsp;` : ''}${esc(r.name)}${r.type ? `: <i>${esc(r.type)}</i>` : ''}`;
                    cells.push(`<mxCell id="${id()}" value="${esc(v)}" style="text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;spacingLeft=6;overflow=hidden;fontFamily=${FONT};fontSize=12;" vertex="1" parent="${cid}">${geo(0, 26 + i * 18, c.w, 18)}</mxCell>`);
                });
            }
        } else {
            const style = [
                'html=1;rounded=0;edgeStyle=none;endSize=12;startSize=12;',
                `endArrow=${c.end || 'none'};startArrow=${c.start || 'none'};`,
                c.end === 'triangle' ? 'endArrow=block;endFill=0;endSize=16;' : c.end === 'block' ? 'endFill=1;' : 'endFill=0;',
                'startFill=0;',
                c.dashed ? 'dashed=1;' : ''
            ].join('');
            const [s, ...rest] = c.pts;
            const t = rest.pop();
            const points = rest.length ? `<Array as="points">${rest.map((p) => `<mxPoint x="${p[0]}" y="${p[1]}"/>`).join('')}</Array>` : '';
            cells.push(`<mxCell id="${id()}" style="${esc(style)}" edge="1" parent="1"><mxGeometry relative="1" as="geometry">`
                + `<mxPoint x="${s[0]}" y="${s[1]}" as="sourcePoint"/><mxPoint x="${t[0]}" y="${t[1]}" as="targetPoint"/>${points}</mxGeometry></mxCell>`);
            if (c.label) {
                const size = c.size || 12;
                const lines = linesOf(c.label);
                const w = Math.max(...lines.map((l) => l.t.length)) * size * 0.58 + 10;
                const h = lines.length * size * 1.3 + 4;
                cells.push(`<mxCell id="${id()}" value="${esc(htmlLabel(c.label))}" style="${esc(`text;html=1;fontFamily=${FONT};fontSize=${size};align=center;verticalAlign=middle;${c.lbg === false ? '' : 'labelBackgroundColor=#ffffff;'}`)}" vertex="1" parent="1">${geo(c.lpos[0] - w / 2, c.lpos[1] - h / 2, w, h)}</mxCell>`);
            }
        }
    }
    return `<mxfile host="EventHub docs" type="device">\n  <diagram id="${d.name}" name="${esc(d.title)}">\n`
        + `    <mxGraphModel dx="${d.W}" dy="${d.H}" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="${d.W}" pageHeight="${d.H}" math="0" shadow="0">\n`
        + `      <root>\n        <mxCell id="0"/>\n        <mxCell id="1" parent="0"/>\n${cells.map((c) => `        ${c}`).join('\n')}\n      </root>\n    </mxGraphModel>\n  </diagram>\n</mxfile>\n`;
}

// ---------- PNG 300 dpi ----------
function setDpi(file, dpi) {
    const buf = fs.readFileSync(file);
    const ppm = Math.round(dpi / 0.0254);
    const data = Buffer.alloc(9);
    data.writeUInt32BE(ppm, 0);
    data.writeUInt32BE(ppm, 4);
    data[8] = 1;
    const type = Buffer.from('pHYs');
    const len = Buffer.alloc(4);
    len.writeUInt32BE(9);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(Buffer.concat([type, data])) >>> 0);
    // убрать прежний pHYs и вставить новый сразу после IHDR
    const chunks = [];
    let off = 8;
    while (off < buf.length) {
        const n = buf.readUInt32BE(off);
        const t = buf.toString('ascii', off + 4, off + 8);
        const end = off + 12 + n;
        if (t !== 'pHYs') chunks.push(buf.subarray(off, end));
        if (t === 'IHDR') chunks.push(Buffer.concat([len, type, data, crc]));
        off = end;
    }
    fs.writeFileSync(file, Buffer.concat([buf.subarray(0, 8), ...chunks]));
}

function render(d) {
    // SVG – промежуточный файл, в репозиторий не попадает
    const svgFile = path.join(os.tmpdir(), `eventhub-${d.name}.svg`);
    const pngFile = path.join(OUT, `${d.name}.png`);
    fs.writeFileSync(path.join(OUT, `${d.name}.drawio`), toDrawio(d));
    fs.writeFileSync(svgFile, toSvg(d));
    execFileSync(CHROME, ['--headless', '--disable-gpu', '--hide-scrollbars', `--force-device-scale-factor=${SCALE}`,
        `--window-size=${d.W},${d.H}`, `--screenshot=${pngFile}`, `file:///${svgFile.replace(/\\/g, '/')}`], { stdio: 'ignore' });
    setDpi(pngFile, 300);
    console.log(`${d.name}: ${d.W}x${d.H} → ${Math.round(d.W * SCALE)}x${Math.round(d.H * SCALE)} px, 300 dpi`);
}

module.exports = { diagram, link, clip, center, render };

if (require.main === module) {
    const only = process.argv[2];
    for (const make of require('./diagrams')) {
        const d = make();
        if (!only || d.name === only) render(d);
    }
}
