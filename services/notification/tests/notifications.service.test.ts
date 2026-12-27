const mockNotifications = {
  findById: jest.fn(),
  findByUserId: jest.fn(),
  countByUserId: jest.fn(),
  countUnreadByUserId: jest.fn(),
  create: jest.fn(),
  markAsRead: jest.fn(),
};
const mockPreferences = { findByUserId: jest.fn(), upsert: jest.fn() };

jest.mock('../src/repositories', () => ({
  notificationRepository: mockNotifications,
  preferenceRepository: mockPreferences,
}));

import { notificationsService } from '../src/modules/notifications/notifications.service';
import { notificationQuerySchema } from '../src/modules/notifications/notifications.validator';
import { preferencesService } from '../src/modules/preferences/preferences.service';

const row = (overrides = {}) => ({
  id: 'n1',
  userId: 'u1',
  type: 'welcome',
  channel: 'in_app',
  title: 'Welcome',
  content: 'Hi',
  data: {},
  status: 'sent',
  sentAt: new Date(0),
  readAt: null,
  createdAt: new Date(0),
  ...overrides,
});

beforeEach(() => jest.resetAllMocks());

describe('getNotifications', () => {
  beforeEach(() => {
    mockNotifications.findByUserId.mockResolvedValue([row()]);
    mockNotifications.countByUserId.mockResolvedValue(9);
    mockNotifications.countUnreadByUserId.mockResolvedValue(4);
  });

  it('returns the list, pagination and unread count together', async () => {
    const page = await notificationsService.getNotifications('u1', notificationQuerySchema.parse({ limit: '500' }));
    expect(page.notifications).toHaveLength(1);
    expect(page.pagination).toEqual({ total: 9, limit: 100, offset: 0 });
    expect(page.unreadCount).toBe(4);
  });

  it('pages the unread filter and counts only unread rows', async () => {
    const query = notificationQuerySchema.parse({ unreadOnly: 'true', offset: '2' });
    const page = await notificationsService.getNotifications('u1', query);
    expect(mockNotifications.findByUserId).toHaveBeenCalledWith('u1', { limit: 20, offset: 2, unreadOnly: true });
    expect(page.pagination.total).toBe(4);
  });
});

describe('markAsRead', () => {
  it('hides notifications of other users', async () => {
    mockNotifications.findById.mockResolvedValue(row());
    await expect(notificationsService.markAsRead('u2', 'n1')).rejects.toMatchObject({ statusCode: 404 });
    expect(mockNotifications.markAsRead).not.toHaveBeenCalled();
  });

  it('keeps the first read time', async () => {
    mockNotifications.findById.mockResolvedValue(row({ readAt: new Date(5) }));
    const result = await notificationsService.markAsRead('u1', 'n1');
    expect(result.readAt).toBe(new Date(5).toISOString());
    expect(mockNotifications.markAsRead).not.toHaveBeenCalled();
  });
});

describe('preferences', () => {
  it('returns flat defaults when nothing is saved', async () => {
    mockPreferences.findByUserId.mockResolvedValue(null);
    await expect(preferencesService.getPreferences('u1')).resolves.toEqual({
      emailEnabled: true,
      smsEnabled: false,
      pushEnabled: false,
    });
  });

  it('updates only what was sent and returns the flat shape', async () => {
    mockPreferences.upsert.mockResolvedValue({
      id: 'p1',
      userId: 'u1',
      emailEnabled: false,
      smsEnabled: false,
      pushEnabled: true,
    });
    await expect(preferencesService.updatePreferences('u1', { emailEnabled: false })).resolves.toEqual({
      emailEnabled: false,
      smsEnabled: false,
      pushEnabled: true,
    });
    expect(mockPreferences.upsert).toHaveBeenCalledWith('u1', { emailEnabled: false });
  });
});
