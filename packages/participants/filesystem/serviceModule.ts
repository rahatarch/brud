import type { KernelServiceModuleContext } from '@brud/kernel';
import type { IStorageDriver } from './contracts/index.js';
import {
  FILESYSTEM_CONTEXT_SCOPE,
  FILESYSTEM_ROOT_CONTEXT_FIELD,
  createFileSystemDescriptor,
} from './descriptor/descriptor.js';
import { DurableNodeStorageDriver } from './drivers/DurableNodeStorageDriver.js';
import { createFileMutationJournal } from './events/FileMutationJournal.js';

/**
 * Raw service-module adapter kept for repository compositions that load
 * `serviceModule.ts`. It delegates to the same participant builder as
 * `participant.ts`.
 */
export function createService(context: KernelServiceModuleContext) {
  context.declareContextFields(FILESYSTEM_CONTEXT_SCOPE, [
    {
      name: FILESYSTEM_ROOT_CONTEXT_FIELD,
      type: 'string',
      required: false,
      description: 'Workspace root used when brud.workspace is not composed.',
    },
  ]);

  const options = context.options;
  const driver =
    (options['storageDriver'] as IStorageDriver | undefined) ?? new DurableNodeStorageDriver();
  const mutationJournal = createFileMutationJournal();

  return createFileSystemDescriptor({
    driver,
    mutationJournal,
    resolveGivers: true,
  });
}
