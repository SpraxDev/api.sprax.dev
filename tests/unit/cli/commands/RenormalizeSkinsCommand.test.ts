import type * as PrismaClient from '../../../../src/database/prisma-client/client.js';
import { vitest } from 'vitest';
import { DeepMockProxy } from 'vitest-mock-extended';
import RenormalizeSkinsCommand from '../../../../src/cli/commands/RenormalizeSkinsCommand.js';
import DatabaseClient from '../../../../src/database/DatabaseClient.js';
import ImageManipulator from '../../../../src/minecraft/image/ImageManipulator.js';
import MinecraftSkinNormalizer from '../../../../src/minecraft/skin/manipulator/MinecraftSkinNormalizer.js';
import { readTestResource } from '../../../resources/resources.js';
import { createStrictDeepMock } from '../../../test-helpers.js';

let databaseClient: DeepMockProxy<DatabaseClient>;
let databaseTransaction: DeepMockProxy<PrismaClient.PrismaClient>;
let command: RenormalizeSkinsCommand;

async function computePixelDataHash(png: Buffer): Promise<Buffer<ArrayBuffer>> {
  return (await ImageManipulator.createByImage(png)).calculatePixelDataHashXXH128();
}

async function createSkinRow(id: bigint, fileName: string, normalizedSkin: { pixelDataHash: Buffer } | null) {
  const png = await readTestResource(`skins/${fileName}`);
  return { id, imageBytes: png, pixelDataHash: await computePixelDataHash(png), normalizedSkin };
}

function mockSkinRows(rows: Awaited<ReturnType<typeof createSkinRow>>[]): void {
  databaseClient.skin.findMany.mockResolvedValueOnce(rows as any);
  databaseClient.skin.findMany.mockResolvedValueOnce([]);
}

beforeEach(() => {
  databaseTransaction = createStrictDeepMock<PrismaClient.PrismaClient>({});
  databaseClient = createStrictDeepMock<DatabaseClient>({
    $transaction: vitest.fn().mockImplementation((fn: any) => fn(databaseTransaction)),
  });
  command = new RenormalizeSkinsCommand(databaseClient, new MinecraftSkinNormalizer());

  vitest.spyOn(console, 'log').mockImplementation(() => undefined);
  vitest.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('RenormalizeSkinsCommand', () => {
  test('rejects unknown arguments', async () => {
    await expect(command.execute(['unknown'])).resolves.toBe(false);
    await expect(command.execute(['dry-run', 'dry-run'])).resolves.toBe(false);
  });

  test('pages through all skins by their ID', async () => {
    const normalizedSkinHash = await computePixelDataHash(await readTestResource('skins/legacy-normalized.png'));
    databaseClient.skin.findMany.mockResolvedValueOnce([await createSkinRow(7n, 'legacy.png', { pixelDataHash: normalizedSkinHash })] as any);
    databaseClient.skin.findMany.mockResolvedValueOnce([await createSkinRow(8n, 'legacy-normalized.png', null)] as any);
    databaseClient.skin.findMany.mockResolvedValueOnce([]);

    await expect(command.execute([])).resolves.toBe(true);

    expect(databaseClient.skin.findMany.mock.calls.map((call) => call[0]?.where)).toEqual([
      undefined,
      { id: { gt: 7n } },
      { id: { gt: 8n } },
    ]);
    expect(databaseClient.$transaction).toHaveBeenCalledTimes(0);
  });

  test('links a skin to its new normalized version and keeps the old one', async () => {
    const staleNormalizedSkin = { pixelDataHash: Buffer.alloc(16, 1) };
    mockSkinRows([await createSkinRow(7n, 'legacy.png', staleNormalizedSkin)]);
    databaseTransaction.skin.upsert.mockResolvedValue({ id: 9n } as any);
    databaseTransaction.skin.update.mockResolvedValue({ id: 7n } as any);

    await expect(command.execute([])).resolves.toBe(true);

    const expectedNormalizedSkinHash = await computePixelDataHash(await readTestResource('skins/legacy-normalized.png'));
    expect(databaseTransaction.skin.upsert).toHaveBeenCalledTimes(1);
    const upsertArgs = databaseTransaction.skin.upsert.mock.calls[0][0];
    expect(upsertArgs.where).toEqual({ pixelDataHash: expectedNormalizedSkinHash });
    expect(upsertArgs.update).toEqual({});
    expect(upsertArgs.create.pixelDataHash).toEqual(expectedNormalizedSkinHash);
    await expect(computePixelDataHash(Buffer.from(upsertArgs.create.imageBytes as Uint8Array))).resolves.toEqual(expectedNormalizedSkinHash);

    expect(databaseTransaction.skin.update).toHaveBeenCalledExactlyOnceWith({
      where: { id: 7n },
      data: { normalizedSkinId: 9n },
      select: { id: true },
    });
    expect(databaseTransaction.skin.deleteMany).toHaveBeenCalledTimes(0);
    expect(databaseTransaction.skin.delete).toHaveBeenCalledTimes(0);
  });

  test('unlinks the normalized version of a skin that is already normalized', async () => {
    mockSkinRows([await createSkinRow(7n, 'legacy-normalized.png', { pixelDataHash: Buffer.alloc(16, 1) })]);
    databaseTransaction.skin.update.mockResolvedValue({ id: 7n } as any);

    await expect(command.execute([])).resolves.toBe(true);

    expect(databaseTransaction.skin.update).toHaveBeenCalledExactlyOnceWith({
      where: { id: 7n },
      data: { normalizedSkinId: null },
      select: { id: true },
    });
  });

  test('does not write anything with dry-run', async () => {
    mockSkinRows([await createSkinRow(7n, 'legacy.png', { pixelDataHash: Buffer.alloc(16, 1) })]);

    await expect(command.execute(['dry-run'])).resolves.toBe(true);

    expect(databaseClient.$transaction).toHaveBeenCalledTimes(0);
  });

  test('keeps going after a skin failed', async () => {
    const normalizedSkinHash = await computePixelDataHash(await readTestResource('skins/legacy-normalized.png'));
    mockSkinRows([
      { id: 6n, imageBytes: Buffer.from('not a PNG'), pixelDataHash: Buffer.alloc(16, 2), normalizedSkin: null },
      await createSkinRow(7n, 'legacy.png', { pixelDataHash: normalizedSkinHash }),
    ]);

    await expect(command.execute([])).resolves.toBe(true);

    expect(console.error).toHaveBeenCalledTimes(1);
    expect(databaseClient.skin.findMany).toHaveBeenCalledTimes(2);
  });
});
