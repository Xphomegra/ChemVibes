import {
  AtomLabelBox,
  computeAtomValenceInfo,
  findSmallRings,
  getAtomLabelBox,
  getBondTrimDistance,
  getDoubleBondOffsetDirection,
  isSymmetricDoubleBond,
  shouldShowAtomSymbol,
} from './chemistry';
import { getElementInfo } from './elements';
import { DisplaySettings, Molecule } from './types';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Render a standalone, tightly cropped publication-grade SVG string of the molecule.
 */
export function moleculeToSvgString(mol: Molecule, settings: DisplaySettings): string {
  if (mol.atoms.length === 0) {
    return '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="120" viewBox="0 0 200 120"></svg>';
  }

  const padding = 36;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const a of mol.atoms) {
    if (a.x < minX) minX = a.x;
    if (a.y < minY) minY = a.y;
    if (a.x > maxX) maxX = a.x;
    if (a.y > maxY) maxY = a.y;
  }

  const vx = minX - padding;
  const vy = minY - padding;
  const vw = Math.max(120, maxX - minX + padding * 2);
  const vh = Math.max(100, maxY - minY + padding * 2);

  const atomMap = new Map(mol.atoms.map((a) => [a.id, a]));
  const rings = findSmallRings(mol.atoms, mol.bonds);
  const strokeW = settings.bondThickness || 1.8;

  const bondElements: string[] = [];
  const labelBoxes = new Map<string, AtomLabelBox>();
  for (const atom of mol.atoms) {
    if (shouldShowAtomSymbol(atom, mol.bonds, settings)) {
      const valInfo = computeAtomValenceInfo(atom, mol.bonds);
      const hCount = settings.showImplicitHydrogens ? valInfo.implicitH : 0;
      labelBoxes.set(atom.id, getAtomLabelBox(atom, mol.atoms, mol.bonds, hCount));
    }
  }

  for (const bond of mol.bonds) {
    const a1 = atomMap.get(bond.from);
    const a2 = atomMap.get(bond.to);
    if (!a1 || !a2) continue;

    const dx = a2.x - a1.x;
    const dy = a2.y - a1.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;

    const trim1 = getBondTrimDistance(a1, labelBoxes.get(a1.id) ?? null, ux, uy, len);
    const trim2 = getBondTrimDistance(a2, labelBoxes.get(a2.id) ?? null, -ux, -uy, len);
    const x1 = a1.x + ux * trim1;
    const y1 = a1.y + uy * trim1;
    const x2 = a2.x - ux * trim2;
    const y2 = a2.y - uy * trim2;

    if (bond.stereo === 'up') {
      const w = 4.2;
      const pts = `${x1.toFixed(2)},${y1.toFixed(2)} ${(x2 + nx * w).toFixed(2)},${(y2 + ny * w).toFixed(2)} ${(x2 - nx * w).toFixed(2)},${(y2 - ny * w).toFixed(2)}`;
      bondElements.push(`<polygon points="${pts}" fill="#0F172A" />`);
      continue;
    }

    if (bond.stereo === 'down') {
      const steps = 6;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const px = x1 + (x2 - x1) * t;
        const py = y1 + (y2 - y1) * t;
        const w = 4.2 * t;
        bondElements.push(
          `<line x1="${(px - nx * w).toFixed(2)}" y1="${(py - ny * w).toFixed(2)}" x2="${(px + nx * w).toFixed(2)}" y2="${(py + ny * w).toFixed(2)}" stroke="#0F172A" stroke-width="${(strokeW * 0.85).toFixed(2)}" stroke-linecap="round" />`
        );
      }
      continue;
    }

    if (bond.stereo === 'either') {
      const waves = 8;
      let d = `M ${x1.toFixed(2)} ${y1.toFixed(2)}`;
      for (let s = 1; s <= waves; s++) {
        const t = s / waves;
        const amp = s % 2 === 1 ? 3 : -3;
        const px = x1 + (x2 - x1) * t + nx * amp * (s === waves ? 0 : 1);
        const py = y1 + (y2 - y1) * t + ny * amp * (s === waves ? 0 : 1);
        d += ` L ${px.toFixed(2)} ${py.toFixed(2)}`;
      }
      bondElements.push(
        `<path d="${d}" fill="none" stroke="#0F172A" stroke-width="${strokeW}" stroke-linecap="round" stroke-linejoin="round" />`
      );
      continue;
    }

    if (bond.order === 1) {
      bondElements.push(
        `<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" stroke="#0F172A" stroke-width="${strokeW}" stroke-linecap="round" />`
      );
    } else if (bond.order === 2) {
      const sym = isSymmetricDoubleBond(bond, mol.bonds, rings);
      if (sym) {
        const off = 2.4;
        bondElements.push(
          `<line x1="${(x1 + nx * off).toFixed(2)}" y1="${(y1 + ny * off).toFixed(2)}" x2="${(x2 + nx * off).toFixed(2)}" y2="${(y2 + ny * off).toFixed(2)}" stroke="#0F172A" stroke-width="${strokeW}" stroke-linecap="round" />`
        );
        bondElements.push(
          `<line x1="${(x1 - nx * off).toFixed(2)}" y1="${(y1 - ny * off).toFixed(2)}" x2="${(x2 - nx * off).toFixed(2)}" y2="${(y2 - ny * off).toFixed(2)}" stroke="#0F172A" stroke-width="${strokeW}" stroke-linecap="round" />`
        );
      } else {
        const dir = getDoubleBondOffsetDirection(bond, mol.atoms, mol.bonds, rings);
        const off = 4.6 * dir;
        const inset = 4;
        const sx1 = x1 + ux * inset + nx * off;
        const sy1 = y1 + uy * inset + ny * off;
        const sx2 = x2 - ux * inset + nx * off;
        const sy2 = y2 - uy * inset + ny * off;
        bondElements.push(
          `<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" stroke="#0F172A" stroke-width="${strokeW}" stroke-linecap="round" />`
        );
        bondElements.push(
          `<line x1="${sx1.toFixed(2)}" y1="${sy1.toFixed(2)}" x2="${sx2.toFixed(2)}" y2="${sy2.toFixed(2)}" stroke="#0F172A" stroke-width="${(strokeW * 0.9).toFixed(2)}" stroke-linecap="round" />`
        );
      }
    } else if (bond.order === 3) {
      const off = 4.0;
      bondElements.push(
        `<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" stroke="#0F172A" stroke-width="${strokeW}" stroke-linecap="round" />`
      );
      bondElements.push(
        `<line x1="${(x1 + nx * off).toFixed(2)}" y1="${(y1 + ny * off).toFixed(2)}" x2="${(x2 + nx * off).toFixed(2)}" y2="${(y2 + ny * off).toFixed(2)}" stroke="#0F172A" stroke-width="${(strokeW * 0.85).toFixed(2)}" stroke-linecap="round" />`
      );
      bondElements.push(
        `<line x1="${(x1 - nx * off).toFixed(2)}" y1="${(y1 - ny * off).toFixed(2)}" x2="${(x2 - nx * off).toFixed(2)}" y2="${(y2 - ny * off).toFixed(2)}" stroke="#0F172A" stroke-width="${(strokeW * 0.85).toFixed(2)}" stroke-linecap="round" />`
      );
    } else if (bond.order === 4) {
      const dir = getDoubleBondOffsetDirection(bond, mol.atoms, mol.bonds, rings);
      const off = 4.6 * dir;
      bondElements.push(
        `<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" stroke="#0F172A" stroke-width="${strokeW}" stroke-linecap="round" />`
      );
      bondElements.push(
        `<line x1="${(x1 + nx * off).toFixed(2)}" y1="${(y1 + ny * off).toFixed(2)}" x2="${(x2 + nx * off).toFixed(2)}" y2="${(y2 + ny * off).toFixed(2)}" stroke="#0F172A" stroke-width="${(strokeW * 0.85).toFixed(2)}" stroke-dasharray="3 3" stroke-linecap="round" />`
      );
    }
  }

  const atomElements: string[] = [];
  for (const atom of mol.atoms) {
    if (!shouldShowAtomSymbol(atom, mol.bonds, settings)) continue;
    const info = getElementInfo(atom.element);
    const color = settings.cpkColors ? info.color : '#0F172A';
    const valInfo = computeAtomValenceInfo(atom, mol.bonds);
    const hCount = settings.showImplicitHydrogens ? valInfo.implicitH : 0;
    const box = labelBoxes.get(atom.id) || getAtomLabelBox(atom, mol.atoms, mol.bonds, hCount);

    const chargeStr =
      atom.charge > 0
        ? atom.charge === 1
          ? '+'
          : `${atom.charge}+`
        : atom.charge < 0
          ? atom.charge === -1
            ? '−'
            : `${Math.abs(atom.charge)}−`
          : '';

    const isVerticalH = hCount > 0 && (box.placement === 'top' || box.placement === 'bottom');
    const isLeftH = hCount > 0 && box.placement === 'left';
    const isRightH = hCount > 0 && box.placement === 'right';
    const mainAnchor = isLeftH ? 'end' : isRightH ? 'start' : 'middle';
    const mainX = isLeftH
      ? atom.x + box.elHalfW
      : isRightH
        ? atom.x - box.elHalfW
        : atom.x;

    const hPart = hCount > 1 ? `H<tspan dy="3" font-size="9.5">${hCount}</tspan><tspan dy="-3"></tspan>` : hCount === 1 ? 'H' : '';
    const mainContent = `${isLeftH ? hPart : ''}${escapeXml(atom.element)}${isRightH ? hPart : ''}${
      chargeStr ? `<tspan dy="-5" font-size="9.5">${escapeXml(chargeStr)}</tspan>` : ''
    }`;

    atomElements.push(
      `<rect x="${(box.minX + 1.5).toFixed(2)}" y="${(box.minY + 1.5).toFixed(2)}" width="${Math.max(4, box.maxX - box.minX - 3).toFixed(2)}" height="${Math.max(4, box.maxY - box.minY - 3).toFixed(2)}" rx="4" fill="#FFFFFF" />`
    );
    atomElements.push(
      `<text x="${mainX.toFixed(2)}" y="${(atom.y + 4.8).toFixed(2)}" text-anchor="${mainAnchor}" font-family="IBM Plex Sans, Arial, sans-serif" font-size="13.5" font-weight="600" fill="${color}">${mainContent}</text>`
    );
    if (isVerticalH) {
      const hy = atom.y + 4.8 + (box.placement === 'top' ? -12.2 : 12.2);
      atomElements.push(
        `<text x="${atom.x.toFixed(2)}" y="${hy.toFixed(2)}" text-anchor="middle" font-family="IBM Plex Sans, Arial, sans-serif" font-size="13.5" font-weight="600" fill="${color}">${hPart}</text>`
      );
    }
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(vw)}" height="${Math.round(vh)}" viewBox="${vx.toFixed(1)} ${vy.toFixed(1)} ${vw.toFixed(1)} ${vh.toFixed(1)}">
  <rect x="${vx.toFixed(1)}" y="${vy.toFixed(1)}" width="${vw.toFixed(1)}" height="${vh.toFixed(1)}" fill="#FFFFFF" />
  <g>${bondElements.join('\n    ')}</g>
  <g>${atomElements.join('\n    ')}</g>
</svg>`;
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function downloadPngFromSvg(
  filename: string,
  svgString: string,
  scale = 3
): Promise<void> {
  return new Promise((resolve, reject) => {
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgString, 'image/svg+xml');
    const svgEl = doc.documentElement;
    const width = parseFloat(svgEl.getAttribute('width') || '400');
    const height = parseFloat(svgEl.getAttribute('height') || '300');

    const img = new Image();
    const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);

    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);

      canvas.toBlob((blob) => {
        if (!blob) {
          reject(new Error('Failed to generate PNG blob'));
          return;
        }
        const pngUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = pngUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(pngUrl);
        resolve();
      }, 'image/png');
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}
