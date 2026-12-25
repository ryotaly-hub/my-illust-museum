"""画像を numpy の配列で読み書きする小道具。配列は [行（上から）, 列, 色]、値は 0〜1（ファイルに入っている値のまま）。"""
import bpy
import numpy as np


def load(path, size=None):
    img = bpy.data.images.load(str(path))
    img.colorspace_settings.name = 'Non-Color'
    if size:
        img.scale(size, size)
    w, h = img.size
    px = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    return px.reshape(h, w, 4)[::-1, :, :3].copy()


def pixels_of(img):
    w, h = img.size
    px = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(px)
    return px.reshape(h, w, 4)[::-1, :, :3].copy()


def save_webp(arr, path, quality=90):
    """WebP で保存し、読み直した画像データブロックを返す"""
    h, w = arr.shape[:2]
    img = bpy.data.images.new(path.stem + '_tmp', w, h, alpha=False, float_buffer=False)
    img.colorspace_settings.name = 'Non-Color'
    rgba = np.ones((h, w, 4), np.float32)
    rgba[:, :, :3] = np.clip(arr, 0, 1)
    img.pixels.foreach_set(rgba[::-1].ravel())
    img.file_format = 'WEBP'
    img.save(filepath=str(path), quality=quality)
    bpy.data.images.remove(img)
    return bpy.data.images.load(str(path))


def to_srgb(x):
    x = np.clip(x, 0, None)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1 / 2.4) - 0.055)


def to_linear(x):
    return np.where(x <= 0.04045, x / 12.92, np.power((x + 0.055) / 1.055, 2.4))


def encode_hdr(arr, path, quality=92, top=99.9):
    """明るさの幅が広い画像を、scale で割って sRGB の WebP にする。scale を返す"""
    scale = float(max(np.percentile(arr.max(axis=2), top), 1e-3))
    save_webp(to_srgb(arr / scale), path, quality)
    return round(scale, 5)


def noise(size, sigma, seed):
    """上下左右がつながる、なめらかなむら（平均 0、ばらつき 1）"""
    f = np.fft.fftfreq(size)
    soft = np.exp(-2 * (np.pi * sigma) ** 2 * (f[:, None] ** 2 + f[None, :] ** 2))
    a = np.fft.ifft2(np.fft.fft2(np.random.default_rng(seed).standard_normal((size, size))) * soft).real
    return (a - a.mean()) / a.std()


def bumps(height, step):
    """高さ（m）の画像から、上下左右がつながる法線の画像を作る。step は 1 画素の実寸"""
    gx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / (2 * step)
    gy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) / (2 * step)
    n = np.stack([-gx, gy, np.ones_like(gx)], axis=2)
    return n / np.linalg.norm(n, axis=2, keepdims=True) * 0.5 + 0.5
