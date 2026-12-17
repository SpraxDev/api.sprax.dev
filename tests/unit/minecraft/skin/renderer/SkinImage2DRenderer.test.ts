import SkinImageManipulator from '../../../../../src/minecraft/skin/manipulator/SkinImageManipulator.js';
import SkinImage2DRenderer from '../../../../../src/minecraft/skin/renderer/SkinImage2DRenderer.js';

describe('SkinImage2DRenderer', () => {
  async function createRedSkinWithBlueOverlay(overlayAlpha: number): Promise<SkinImageManipulator> {
    const skin = await SkinImageManipulator.createEmpty();
    skin.drawRect(0, 0, 64, 64, { r: 0, g: 0, b: 255, alpha: overlayAlpha });
    for (const area of [[0, 0, 32, 16], [0, 16, 56, 16], [16, 48, 32, 16]]) {
      skin.drawRect(area[0], area[1], area[2], area[3], { r: 255, g: 0, b: 0, alpha: 255 });
    }
    return skin;
  }

  test('drops overlay pixels below the alpha cutoff of the vanilla client', async () => {
    const skin = await createRedSkinWithBlueOverlay(25);
    const renderer = new SkinImage2DRenderer();

    expect((await renderer.extractHead(skin, true)).getColor(3, 3)).toEqual({ r: 255, g: 0, b: 0, alpha: 255 });
    expect((await renderer.extractBody(skin, true, false)).getColor(6, 12)).toEqual({ r: 255, g: 0, b: 0, alpha: 255 });
  });

  test('blends overlay pixels at the alpha cutoff of the vanilla client', async () => {
    const skin = await createRedSkinWithBlueOverlay(26);
    const renderer = new SkinImage2DRenderer();

    for (const color of [(await renderer.extractHead(skin, true)).getColor(3, 3), (await renderer.extractBody(skin, true, false)).getColor(6, 12)]) {
      expect(color.r).toBeLessThan(255);
      expect(color.b).toBeGreaterThan(0);
      expect(color.alpha).toBe(255);
    }
  });
});
