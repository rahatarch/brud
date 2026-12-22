/**
 * BrudOS participant module for `@brud/filesystem`.
 *
 * Exports `createService` built with the SDK's `defineParticipant`. The
 * workspace root comes from the `brud.workspace` giver at runtime; hosts that
 * do not compose `@brud/workspace` may pass `filesystem.root` instead.
 */
import { createFileSystemParticipant } from './descriptor/descriptor.js';

export const createService = createFileSystemParticipant({ resolveGivers: true });
