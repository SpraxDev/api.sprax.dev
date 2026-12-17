import ImageManipulator from '../../../../../src/minecraft/image/ImageManipulator.js';
import MinecraftSkinNormalizer from '../../../../../src/minecraft/skin/manipulator/MinecraftSkinNormalizer.js';
import SkinImageManipulator from '../../../../../src/minecraft/skin/manipulator/SkinImageManipulator.js';
import LegacyMinecraft3DRenderer from '../../../../../src/minecraft/skin/renderer/LegacyMinecraft3DRenderer.js';

type ChannelRange = { min: number, max: number };
type PixelStats = { count: number, r: ChannelRange, g: ChannelRange, b: ChannelRange, alpha: ChannelRange };

describe('LegacyMinecraft3DRenderer', () => {
  const renderer = new LegacyMinecraft3DRenderer(new MinecraftSkinNormalizer());

  async function createRedSkinWithBlueOverlay(overlayAlpha: number): Promise<SkinImageManipulator> {
    const skin = await SkinImageManipulator.createEmpty();
    skin.drawRect(0, 0, 64, 64, { r: 0, g: 0, b: 255, alpha: overlayAlpha });
    for (const area of [[0, 0, 32, 16], [0, 16, 56, 16], [16, 48, 32, 16]]) {
      skin.drawRect(area[0], area[1], area[2], area[3], { r: 255, g: 0, b: 0, alpha: 255 });
    }
    return skin;
  }

  function createEmptyStats(): PixelStats {
    const emptyRange = (): ChannelRange => ({ min: 255, max: 0 });
    return { count: 0, r: emptyRange(), g: emptyRange(), b: emptyRange(), alpha: emptyRange() };
  }

  async function collectPixelStats(image: ImageManipulator): Promise<{ opaque: PixelStats, translucent: PixelStats }> {
    const pixels = (await image.toRaw()).data;
    const stats = { opaque: createEmptyStats(), translucent: createEmptyStats() };

    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] === 0) {
        continue;
      }

      const target = pixels[i + 3] === 255 ? stats.opaque : stats.translucent;
      ++target.count;
      for (const [offset, channel] of [target.r, target.g, target.b, target.alpha].entries()) {
        channel.min = Math.min(channel.min, pixels[i + offset]);
        channel.max = Math.max(channel.max, pixels[i + offset]);
      }
    }
    return stats;
  }

  test('blends a half-transparent overlay with the first layer', async () => {
    const skin = await createRedSkinWithBlueOverlay(128);
    const { opaque, translucent } = await collectPixelStats(await renderer.renderSkin(skin, 'head', true, false));

    expect(opaque.count).toBeGreaterThan(0);
    expect(opaque.r.min).toBeGreaterThanOrEqual(125);
    expect(opaque.r.max).toBeLessThanOrEqual(129);
    expect(opaque.g.max).toBe(0);
    expect(opaque.b.min).toBeGreaterThanOrEqual(126);
    expect(opaque.b.max).toBeLessThanOrEqual(130);

    // Around the head, the overlay's front and back faces are stacked in front of the empty background (only one of them on some silhouette pixels)
    expect(translucent.count).toBeGreaterThan(0);
    expect(translucent.alpha.min).toBeGreaterThanOrEqual(126);
    expect(translucent.alpha.max).toBeLessThanOrEqual(193);
    expect(translucent.r.max).toBe(0);
    expect(translucent.g.max).toBe(0);
    expect(translucent.b.min).toBeGreaterThanOrEqual(253);
  });

  test('drops overlay pixels below the alpha cutoff of the vanilla client', async () => {
    const skin = await createRedSkinWithBlueOverlay(25);
    const { opaque, translucent } = await collectPixelStats(await renderer.renderSkin(skin, 'head', true, false));

    expect(opaque.count).toBeGreaterThan(0);
    expect(opaque.r.min).toBe(255);
    expect(opaque.b.max).toBe(0);
    expect(translucent.count).toBe(0);
  });

  test('keeps overlay pixels at the alpha cutoff of the vanilla client', async () => {
    const skin = await createRedSkinWithBlueOverlay(26);
    const { opaque, translucent } = await collectPixelStats(await renderer.renderSkin(skin, 'head', true, false));

    expect(opaque.count).toBeGreaterThan(0);
    expect(opaque.r.max).toBeLessThan(255);
    expect(opaque.b.min).toBeGreaterThan(0);
    expect(translucent.count).toBeGreaterThan(0);
  });

  test.each([[true], [false]])('blends the overlay with the first layer on the body (slim: %j)', async (slim: boolean) => {
    const skin = await createRedSkinWithBlueOverlay(128);
    const { opaque } = await collectPixelStats(await renderer.renderSkin(skin, 'body', true, slim));

    // Every body part is covered by at least one overlay face, but never hidden by it
    expect(opaque.count).toBeGreaterThan(0);
    expect(opaque.r.min).toBeGreaterThan(0);
    expect(opaque.r.max).toBeLessThanOrEqual(129);
    expect(opaque.g.max).toBe(0);
    expect(opaque.b.min).toBeGreaterThanOrEqual(126);
    expect(opaque.b.max).toBeLessThan(255);
  });
});
