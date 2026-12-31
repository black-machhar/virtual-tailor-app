// Virtual Tailor - preview engine.
// Takes the model photo + two garment masks and paints the chosen fabrics onto the shirt and the trousers,
// keeping the photo's folds, shadows and fine detail.  The values below are the tuned settings from the PoC.
(function () {
  'use strict';

  // ---- Settings (tuned) ----------------------------------------------------
  const S = {
    BASE_IMAGE:    '/assets/model.jpg',          // male model, plain white shirt + plain trousers
    SHIRT_MASK:    '/assets/shirt_mask.png',     // white = shirt area, black = everything else
    TROUSER_MASK:  '/assets/trouser_mask.png',   // white = trouser area, black = everything else
    FABRIC_SCALE:  0.3,     // pattern size when a fabric has no real-size info (lower = smaller pattern)
    PX_PER_CM:     5.5,     // about how many photo pixels are 1 cm on the model (180 cm tall man = ~1000 px)
    SHADING:       1,       // how much the photo's lighting is applied to the fabric
    SHADE_SMOOTH:  1,
    ALPHA_LOW:     0.15,    // mask values below this are treated as outside (removes the pale rim at edges)
    ALPHA_HIGH:    0.85,    // mask values above this are treated as fully inside
    MAX_SHADE:     90,      // limit on how far the photo's light/dark can change the fabric (0-255 scale)
    DETAIL_GAIN:   1,       // extra contrast on fine detail: stitching, buttons, collar edges, creases (0 = off)
    DETAIL_RADIUS: 2,
    DETAIL_MAX:    45,
    DARK_FOLDS:    0.5,     // dark fabrics: stronger folds, colour unchanged (0 = off)
    SHARPEN:       0.2      // sharpens the model photo itself: face, hands, shoes (0 = off)
  };

  const imgCache = {};
  let baseP = null;
  const maskCache = {};
  const tileCache = {};

  function loadImg(src) {
    if (!imgCache[src]) {
      imgCache[src] = new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => { delete imgCache[src]; reject(new Error('Could not load ' + src)); };
        img.src = src;
      });
    }
    return imgCache[src];
  }

  function pixelsOf(source, w, h, fill) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const x = c.getContext('2d', { willReadFrequently: true });
    if (fill) { x.fillStyle = fill; x.fillRect(0, 0, w, h); }
    x.drawImage(source, 0, 0, w, h);
    return x.getImageData(0, 0, w, h).data;
  }

  function boxBlur(src, w, h, r) {
    if (r <= 0) return src;
    const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
    const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
    const d = 2 * r + 1;
    for (let y = 0; y < h; y++) {
      const row = y * w; let acc = 0;
      for (let x = -r; x <= r; x++) acc += src[row + clamp(x, 0, w - 1)];
      for (let x = 0; x < w; x++) {
        tmp[row + x] = acc / d;
        acc += src[row + clamp(x + r + 1, 0, w - 1)] - src[row + clamp(x - r, 0, w - 1)];
      }
    }
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let y = -r; y <= r; y++) acc += tmp[clamp(y, 0, h - 1) * w + x];
      for (let y = 0; y < h; y++) {
        out[y * w + x] = acc / d;
        acc += tmp[clamp(y + r + 1, 0, h - 1) * w + x] - tmp[clamp(y - r, 0, h - 1) * w + x];
      }
    }
    return out;
  }

  function getBase() {
    if (!baseP) {
      baseP = loadImg(S.BASE_IMAGE).then(img => {
        const w = img.width, h = img.height, n = w * h;
        const orig = pixelsOf(img, w, h, '#ffffff');
        const raw = new Float32Array(n);
        for (let i = 0, p = 0; i < n; i++, p += 4) raw[i] = 0.299 * orig[p] + 0.587 * orig[p + 1] + 0.114 * orig[p + 2];
        const detail = new Float32Array(n);
        if (S.DETAIL_GAIN > 0) {
          const soft = boxBlur(raw, w, h, S.DETAIL_RADIUS);
          for (let i = 0; i < n; i++) detail[i] = Math.max(-S.DETAIL_MAX, Math.min(S.DETAIL_MAX, S.DETAIL_GAIN * (raw[i] - soft[i])));
        }
        const data = new Uint8ClampedArray(orig);
        if (S.SHARPEN > 0) {
          const ch = new Float32Array(n);
          for (let c = 0; c < 3; c++) {
            for (let i = 0, p = c; i < n; i++, p += 4) ch[i] = orig[p];
            const blur = boxBlur(ch, w, h, 1);
            for (let i = 0, p = c; i < n; i++, p += 4) data[p] = orig[p] + S.SHARPEN * (orig[p] - blur[i]);
          }
        }
        return { w, h, data, lum: boxBlur(raw, w, h, S.SHADE_SMOOTH), detail };
      });
    }
    return baseP;
  }

  function getMask(src) {
    if (!maskCache[src]) {
      maskCache[src] = Promise.all([loadImg(src), getBase()]).then(([img, base]) => {
        const px = pixelsOf(img, base.w, base.h);
        const n = base.w * base.h;
        const raw = new Float32Array(n);
        let x0 = base.w, y0 = base.h, x1 = -1, y1 = -1, count = 0;
        const hist = new Uint32Array(256);
        for (let i = 0; i < n; i++) {
          const a = px[i * 4] / 255;
          if (a > 0) {
            raw[i] = a;
            const x = i % base.w, y = (i / base.w) | 0;
            if (x < x0) x0 = x; if (x > x1) x1 = x;
            if (y < y0) y0 = y; if (y > y1) y1 = y;
            if (a > 0.5) { hist[Math.min(255, Math.round(base.lum[i]))]++; count++; }
          }
        }
        let acc = 0, avg = 128;
        for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= count / 2) { avg = v; break; } }
        const soft = raw;
        const alpha = new Uint8Array(n);
        for (let i = 0; i < n; i++) {
          const t = Math.min(1, Math.max(0, (soft[i] - S.ALPHA_LOW) / (S.ALPHA_HIGH - S.ALPHA_LOW)));
          alpha[i] = Math.round(t * 255);
        }
        return { alpha, avg, soft, x0: Math.max(0, x0 - 1), y0: Math.max(0, y0 - 1), x1: Math.min(base.w - 1, x1 + 1), y1: Math.min(base.h - 1, y1 + 1) };
      });
    }
    return maskCache[src];
  }

  // Fabric tiled across the model size. If the fabric knows how wide its photo is in real life
  // (swatchWidthCm), the pattern is drawn at true size; otherwise the old FABRIC_SCALE is used.
  // adj.scale (percent, 100 = normal) makes the pattern bigger or smaller; adj.mirror = false repeats exact copies
  // instead of mirroring every other tile.
  function getTile(fabric, adj) {
    const scale = Math.max(10, Math.min(500, (adj && adj.scale) || 100)) / 100;
    const mirror = !adj || adj.mirror !== false;
    const key = fabric.code + '|' + fabric.image + '|' + (fabric.swatchWidthCm || '') + '|' + scale + '|' + mirror;
    if (!tileCache[key]) {
      tileCache[key] = Promise.all([loadImg(fabric.imageUrl), getBase()]).then(([img, base]) => {
        const c = document.createElement('canvas');
        c.width = base.w; c.height = base.h;
        const t = c.getContext('2d', { willReadFrequently: true });
        t.imageSmoothingEnabled = true;
        t.imageSmoothingQuality = 'high';
        let tw, th;
        if (fabric.swatchWidthCm) { tw = fabric.swatchWidthCm * S.PX_PER_CM; th = tw * img.height / img.width; }
        else { tw = img.width * S.FABRIC_SCALE; th = img.height * S.FABRIC_SCALE; }
        tw = Math.max(8, tw * scale); th = Math.max(8, th * scale);
        for (let ty = 0; ty * th < base.h; ty++) {
          for (let tx = 0; tx * tw < base.w; tx++) {
            const flipX = mirror && tx % 2 === 1, flipY = mirror && ty % 2 === 1;   // mirror every other tile so edges meet
            t.save();
            t.translate(tx * tw + (flipX ? tw : 0), ty * th + (flipY ? th : 0));
            t.scale(flipX ? -1 : 1, flipY ? -1 : 1);
            t.drawImage(img, 0, 0, tw, th);
            t.restore();
          }
        }
        return { data: t.getImageData(0, 0, base.w, base.h).data, tw, th };
      });
      tileCache[key].catch(() => { delete tileCache[key]; });
      const keys = Object.keys(tileCache); if (keys.length > 12) delete tileCache[keys[0]];   // keep memory small while sliding
    }
    return tileCache[key];
  }

  // Studio fine-tune: brightness / warmth / tint on a copy of the tile (the cached tile is never changed).
  function tuneTile(tile, adj) {
    if (!adj || (!adj.bright && !adj.warm && !adj.tint)) return tile;
    const g = 1 + (adj.bright || 0) / 100, w = (adj.warm || 0) / 100, t = (adj.tint || 0) / 100;
    const m = [g * (1 + w), g * (1 - t), g * (1 - w)];
    const out = new Uint8ClampedArray(tile.length);
    for (let i = 0; i < tile.length; i += 4) { out[i] = tile[i] * m[0] + 0.5; out[i + 1] = tile[i + 1] * m[1] + 0.5; out[i + 2] = tile[i + 2] * m[2] + 0.5; out[i + 3] = 255; }
    return out;
  }

  function fabricLevel(mask, tile, w) {
    let sum = 0, cnt = 0;
    for (let y = mask.y0; y <= mask.y1; y += 3) {
      for (let x = mask.x0; x <= mask.x1; x += 3) {
        const i = y * w + x;
        if (mask.alpha[i] < 200) continue;
        const p = i * 4;
        sum += 0.299 * tile[p] + 0.587 * tile[p + 1] + 0.114 * tile[p + 2]; cnt++;
      }
    }
    const L = cnt ? sum / cnt : 128;
    return { gain: 1 + S.DARK_FOLDS * Math.max(0, (90 - L) / 90) };
  }

  function shadeAt(base, i, avg, lv) {
    const coarse = Math.max(-S.MAX_SHADE, Math.min(S.MAX_SHADE, S.SHADING * lv.gain * (base.lum[i] - avg)));
    return coarse + base.detail[i] * lv.gain;
  }

  function blendGarment(out, base, mask, tile, lv) {
    const w = base.w;
    for (let y = mask.y0; y <= mask.y1; y++) {
      for (let x = mask.x0; x <= mask.x1; x++) {
        const i = y * w + x;
        const a8 = mask.alpha[i];
        if (a8 === 0) continue;
        const a = a8 / 255;
        const shade = shadeAt(base, i, mask.avg, lv);
        const p = i * 4;
        for (let c = 0; c < 3; c++) {
          const v = Math.max(0, Math.min(255, tile[p + c] + shade));
          out[p + c] = base.data[p + c] * (1 - a) + v * a;
        }
      }
    }
  }

  function blendSeam(out, base, shirtM, shirtTile, trouserM, trouserTile, shirtLv, trouserLv) {
    const w = base.w;
    const y0 = Math.max(shirtM.y0, trouserM.y0), y1 = Math.min(shirtM.y1, trouserM.y1);
    const x0 = Math.max(shirtM.x0, trouserM.x0), x1 = Math.min(shirtM.x1, trouserM.x1);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * w + x;
        const s = shirtM.soft[i], t = trouserM.soft[i];
        if (s < 0.02 || t < 0.02) continue;
        const cover = Math.min(1, s + t);
        const ws = s / (s + t), wt = t / (s + t);
        const shS = shadeAt(base, i, shirtM.avg, shirtLv);
        const shT = shadeAt(base, i, trouserM.avg, trouserLv);
        const p = i * 4;
        for (let c = 0; c < 3; c++) {
          const vs = Math.max(0, Math.min(255, shirtTile[p + c] + shS));
          const vt = Math.max(0, Math.min(255, trouserTile[p + c] + shT));
          out[p + c] = base.data[p + c] * (1 - cover) + (vs * ws + vt * wt) * cover;
        }
      }
    }
  }

  // Paints the two fabrics onto the model. shirt / trouser = fabric records from the API.
  // adj (optional) = { shirt: {scale, mirror, bright, warm, tint}, trouser: {...} } from the Studio sliders.
  // Returns ImageData; .info tells how big one photo is on the garment (cm).
  async function render(shirt, trouser, adj) {
    adj = adj || {};
    const [base, shirtMask, trouserMask, shirtT, trouserT] = await Promise.all([
      getBase(), getMask(S.SHIRT_MASK), getMask(S.TROUSER_MASK), getTile(shirt, adj.shirt), getTile(trouser, adj.trouser)
    ]);
    const shirtTile = tuneTile(shirtT.data, adj.shirt), trouserTile = tuneTile(trouserT.data, adj.trouser);
    const out = new Uint8ClampedArray(base.data);
    const shirtLv = fabricLevel(shirtMask, shirtTile, base.w);
    const trouserLv = fabricLevel(trouserMask, trouserTile, base.w);
    blendGarment(out, base, shirtMask, shirtTile, shirtLv);
    blendGarment(out, base, trouserMask, trouserTile, trouserLv);
    blendSeam(out, base, shirtMask, shirtTile, trouserMask, trouserTile, shirtLv, trouserLv);
    const img = new ImageData(out, base.w, base.h);
    img.info = { shirt: { photoCm: shirtT.tw / S.PX_PER_CM }, trouser: { photoCm: trouserT.tw / S.PX_PER_CM } };
    return img;
  }

  // Warm up the model + masks in the background so the first preview is quick
  function warmUp() { return Promise.all([getBase(), getMask(S.SHIRT_MASK), getMask(S.TROUSER_MASK)]); }

  window.Engine = { render, warmUp, settings: S };
})();
