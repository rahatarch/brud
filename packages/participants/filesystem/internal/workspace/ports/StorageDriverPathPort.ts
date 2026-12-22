import type { IStorageDriver } from '../../../contracts/index.js';
import type { IWorkspacePathPort } from '../contracts/IWorkspaceService.js';

/** Adapts a storage driver to the narrow filesystem surface containment needs. */
export function createStorageDriverPathPort(driver: IStorageDriver): IWorkspacePathPort {
  return {
    lstat: (absolutePath: string) => driver.lstat(absolutePath),
    realpath: (absolutePath: string) => driver.realpath(absolutePath),
  };
}
