export interface PreferenceResponse {
  emailEnabled: boolean;
  smsEnabled: boolean;
  pushEnabled: boolean;
}

export type UpdatePreferenceInput = Partial<PreferenceResponse>;
