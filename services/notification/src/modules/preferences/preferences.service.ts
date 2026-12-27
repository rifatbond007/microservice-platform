import { preferenceRepository } from '../../repositories';
import type { PreferenceResponse, UpdatePreferenceInput } from './preferences.types';

/** What a user who never saved preferences gets; mirrors the schema defaults. */
const DEFAULTS: PreferenceResponse = { emailEnabled: true, smsEnabled: false, pushEnabled: false };

const toResponse = ({ emailEnabled, smsEnabled, pushEnabled }: PreferenceResponse): PreferenceResponse => ({
  emailEnabled,
  smsEnabled,
  pushEnabled,
});

export class PreferencesService {
  async getPreferences(userId: string): Promise<PreferenceResponse> {
    return toResponse((await preferenceRepository.findByUserId(userId)) ?? DEFAULTS);
  }

  async updatePreferences(userId: string, input: UpdatePreferenceInput): Promise<PreferenceResponse> {
    return toResponse(await preferenceRepository.upsert(userId, input));
  }
}

export const preferencesService = new PreferencesService();
