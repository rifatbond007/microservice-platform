import { settingsRepository } from '../../repositories';
import { NotFoundError } from '@ecommerce/common';
import type { SettingInput } from './settings.types';

export class SettingsService {
  findAll(category?: string) {
    return settingsRepository.findAll({ category });
  }

  getPublicSettings() {
    return settingsRepository.findAll({ isPublic: true });
  }

  async findByKey(key: string) {
    const setting = await settingsRepository.findByKey(key);
    if (!setting) {
      throw new NotFoundError('Setting');
    }
    return setting;
  }

  /** All or nothing. Returns the complete list, as GET does. */
  async update(settings: SettingInput[]) {
    await settingsRepository.upsertMany(settings);
    return settingsRepository.findAll();
  }

  async delete(key: string) {
    await this.findByKey(key);
    await settingsRepository.delete(key);
  }
}

export const settingsService = new SettingsService();
