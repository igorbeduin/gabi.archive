import { describe, expect, it, vi } from 'vitest';
import { indexNotUpdatedMessage, reindexAfterSave } from '../../src/lib/index-update';

// Depois de um save, a falha do índice aparece com o motivo (#204).

describe('reindexAfterSave', () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);

  it('não lança quando o reindex passa', async () => {
    await expect(reindexAfterSave(async () => ({ projects: 1 }))).resolves.toBeUndefined();
  });

  it('na falha, diz que a lista foi salva, que o índice não mudou e o motivo', async () => {
    const motivo = 'documento inválido no bucket (catalogs/colagens.manifest.json): x';
    await expect(
      reindexAfterSave(async () => {
        throw new Error(motivo);
      })
    ).rejects.toThrow(indexNotUpdatedMessage(motivo));
    expect(indexNotUpdatedMessage(motivo)).toBe(
      `Lista salva, mas o índice (db.json) não foi atualizado: ${motivo}. Salve de novo para tentar.`
    );
  });
});
