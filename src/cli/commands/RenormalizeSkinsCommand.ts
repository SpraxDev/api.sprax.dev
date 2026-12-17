import { ByteUtils } from '@spraxdev/node-commons/util';
import { injectable } from 'tsyringe';
import { ContainerTokens } from '../../constants.js';
import DatabaseClient from '../../database/DatabaseClient.js';
import MinecraftSkinNormalizer from '../../minecraft/skin/manipulator/MinecraftSkinNormalizer.js';
import SkinImageManipulator from '../../minecraft/skin/manipulator/SkinImageManipulator.js';
import CliCommand from './CliCommand.js';

type RenormalizeResult = {
  processedSkins: number,
  unchanged: number,
  relinked: number,
  errored: number
}

type SkinToRenormalize = {
  id: bigint,
  pixelDataHash: Uint8Array,
  imageBytes: Uint8Array,
  normalizedSkin: { pixelDataHash: Uint8Array } | null
}

@injectable({ token: ContainerTokens.CLI_COMMAND })
export default class RenormalizeSkinsCommand implements CliCommand {
  private static readonly BATCH_SIZE = 500;

  constructor(
    private readonly databaseClient: DatabaseClient,
    private readonly minecraftSkinNormalizer: MinecraftSkinNormalizer,
  ) {
  }

  get commandName(): string {
    return 'renormalize-skins';
  }

  get commandUsage(): string {
    return 'renormalize-skins [dry-run]\n' +
      '    Normalizes every skin again and links it to its new normalized version\n' +
      '    dry-run only counts what would change';
  }

  async execute(args: string[]): Promise<boolean> {
    if (args.length > 1 || (args.length === 1 && args[0] !== 'dry-run')) {
      console.error('Invalid arguments');
      console.error(`Usage: ${this.commandUsage}`);
      return false;
    }
    const dryRun = args.length === 1;

    const result: RenormalizeResult = { processedSkins: 0, unchanged: 0, relinked: 0, errored: 0 };
    let lastSkinId: bigint | null = null;
    while (true) {
      const skins: SkinToRenormalize[] = await this.databaseClient.skin.findMany({
        where: lastSkinId != null ? { id: { gt: lastSkinId } } : undefined,
        orderBy: { id: 'asc' },
        take: RenormalizeSkinsCommand.BATCH_SIZE,
        select: {
          id: true,
          pixelDataHash: true,
          imageBytes: true,
          normalizedSkin: { select: { pixelDataHash: true } },
        },
      });
      if (skins.length === 0) {
        break;
      }

      for (const skin of skins) {
        await this.renormalizeSkinAndCount(skin, dryRun, result);
      }
      lastSkinId = skins[skins.length - 1].id;
      console.log(`Processed ${result.processedSkins} skins (${result.relinked} relinked, ${result.errored} errored)`);
    }

    console.log(dryRun ? '\nFinished dry run (nothing has been changed):' : '\nFinished re-normalizing all skins:');
    console.log(result);
    return true;
  }

  private async renormalizeSkinAndCount(skin: SkinToRenormalize, dryRun: boolean, result: RenormalizeResult): Promise<void> {
    ++result.processedSkins;
    try {
      if (await this.renormalizeSkin(skin, dryRun)) {
        ++result.relinked;
      } else {
        ++result.unchanged;
      }
    } catch (err: any) {
      ++result.errored;
      console.error(`Failed to re-normalize skin ${skin.id}:`, err);
    }
  }

  /**
   * @return whether the skin had (or with dry-run: would have) to be linked to another normalized version
   */
  private async renormalizeSkin(skin: SkinToRenormalize, dryRun: boolean): Promise<boolean> {
    const originalSkin = await SkinImageManipulator.createByImage(ByteUtils.toBuffer(skin.imageBytes));
    const normalizedSkin = await this.minecraftSkinNormalizer.normalizeSkin(originalSkin);
    const normalizedPixelDataHash = normalizedSkin.calculatePixelDataHashXXH128();

    const isAlreadyNormalized = normalizedPixelDataHash.equals(skin.pixelDataHash);
    const expectedNormalizedHash = isAlreadyNormalized ? null : normalizedPixelDataHash;
    if (this.isSameHash(expectedNormalizedHash, skin.normalizedSkin?.pixelDataHash ?? null)) {
      return false;
    }
    if (dryRun) {
      return true;
    }

    const normalizedSkinPng = await normalizedSkin.toPngBuffer();
    await this.databaseClient.$transaction(async (transaction): Promise<void> => {
      let normalizedSkinId: bigint | null = null;
      if (expectedNormalizedHash != null) {
        const persistedNormalizedSkin = await transaction.skin.upsert({
          where: { pixelDataHash: expectedNormalizedHash },
          create: { pixelDataHash: expectedNormalizedHash, imageBytes: ByteUtils.toBuffer(normalizedSkinPng) },
          update: {},
          select: { id: true },
        });
        normalizedSkinId = persistedNormalizedSkin.id;
      }

      await transaction.skin.update({
        where: { id: skin.id },
        data: { normalizedSkinId },
        select: { id: true },
      });
    });
    return true;
  }

  private isSameHash(a: Uint8Array | null, b: Uint8Array | null): boolean {
    if (a == null || b == null) {
      return a === b;
    }
    return Buffer.compare(a, b) === 0;
  }
}
