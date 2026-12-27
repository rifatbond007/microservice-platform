import { audit } from '../../lib/audit';
import { respond } from '../../utils/respond';
import { validate, validateQuery } from '../../utils/validate';
import { settingsService } from './settings.service';
import { settingQuerySchema, updateSettingsSchema } from './settings.types';

export const settingsController = {
  getSettings: respond(async (req) =>
    settingsService.findAll(validateQuery(settingQuerySchema, req.query).category)
  ),

  getPublicSettings: respond(() => settingsService.getPublicSettings()),

  getSetting: respond((req) => settingsService.findByKey(req.params.key)),

  updateSettings: respond(async (req) => {
    const { settings } = validate(updateSettingsSchema, req.body);
    const result = await settingsService.update(settings);
    // Values are left out: a setting may hold something sensitive.
    await audit(req, {
      action: 'UPDATE_SETTINGS',
      entityType: 'setting',
      details: { keys: settings.map(({ key }) => key) },
    });
    return result;
  }),

  deleteSetting: respond(async (req) => {
    const { key } = req.params;
    await settingsService.delete(key);
    await audit(req, { action: 'DELETE_SETTING', entityType: 'setting', entityId: key });
  }),
};
