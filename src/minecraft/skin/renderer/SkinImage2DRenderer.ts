import ImageManipulator from '../../image/ImageManipulator.js';
import SkinImageManipulator from '../manipulator/SkinImageManipulator.js';

export default class SkinImage2DRenderer {
  // Minecraft 26.4.1 discards skin texels with an alpha below 0.1 before blending (ALPHA_CUTOUT of its entity_translucent pipeline)
  private static readonly MIN_VISIBLE_OVERLAY_ALPHA = 26;

  async extractHead(skin: SkinImageManipulator, renderOverlay: boolean): Promise<ImageManipulator> {
    const renderedHead = await ImageManipulator.createEmpty(8, 8);

    renderedHead.drawSubImg(skin, 8, 8, 8, 8, 0, 0, true);
    if (renderOverlay) {
      this.drawOverlay(renderedHead, skin, 40, 8, 8, 8, 0, 0);
    }

    return renderedHead;
  }

  async extractBody(skin: SkinImageManipulator, renderOverlay: boolean, useSlimArms: boolean): Promise<ImageManipulator> {
    const renderedBody = await ImageManipulator.createEmpty(16, 32);
    const armWidth = useSlimArms ? 3 : 4;
    const xOffset = useSlimArms ? 1 : 0;

    renderedBody.drawSubImg(skin, 8, 8, 8, 8, 4, 0, true);  // Head
    renderedBody.drawSubImg(skin, 20, 20, 8, 12, 4, 8, true); // Body
    renderedBody.drawSubImg(skin, 44, 20, armWidth, 12, 0 + xOffset, 8, true);  // Right arm
    renderedBody.drawSubImg(skin, 36, 52, armWidth, 12, 12, 8, true); // Left arm
    renderedBody.drawSubImg(skin, 4, 20, 4, 12, 4, 20, true); // Right leg
    renderedBody.drawSubImg(skin, 20, 52, 4, 12, 8, 20, true);  // Left leg

    if (renderOverlay) {
      this.drawOverlay(renderedBody, skin, 40, 8, 8, 8, 4, 0); // Head
      this.drawOverlay(renderedBody, skin, 20, 36, 8, 12, 4, 8); // Body
      this.drawOverlay(renderedBody, skin, 44, 36, armWidth, 12, 0 + xOffset, 8);  // Right arm
      this.drawOverlay(renderedBody, skin, 52, 52, armWidth, 12, 12, 8); // Left arm
      this.drawOverlay(renderedBody, skin, 4, 36, 4, 12, 4, 20); // Right leg
      this.drawOverlay(renderedBody, skin, 4, 52, 4, 12, 8, 20); // Left leg
    }

    return renderedBody;
  }

  private drawOverlay(target: ImageManipulator, skin: SkinImageManipulator, subX: number, subY: number, width: number, height: number, targetX: number, targetY: number): void {
    for (let i = 0; i < width; ++i) {
      for (let j = 0; j < height; ++j) {
        const color = skin.getColor(subX + i, subY + j);
        if (color.alpha >= SkinImage2DRenderer.MIN_VISIBLE_OVERLAY_ALPHA) {
          target.setColor(targetX + i, targetY + j, ImageManipulator.mergeColors(target.getColor(targetX + i, targetY + j), color));
        }
      }
    }
  }
}
