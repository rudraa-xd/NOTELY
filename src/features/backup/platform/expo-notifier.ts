import * as Notifications from 'expo-notifications';
import type { Notifier } from './reminder-scheduler';

const CHANNEL = 'backup-reminders';

/** Android inexact alarms; the system may deliver them late. The text carries no user data. */
export const expoNotifier: Notifier = {
  async permission() {
    const p = await Notifications.getPermissionsAsync();
    return p.granted ? 'granted' : p.canAskAgain && p.status === 'undetermined' ? 'unknown' : 'denied';
  },
  async request() {
    await ensureChannel();
    return (await Notifications.requestPermissionsAsync()).granted ? 'granted' : 'denied';
  },
  async schedule(at) {
    await ensureChannel();
    return Notifications.scheduleNotificationAsync({
      content: { title: 'Time to back up Notely', body: 'Create a backup and keep it off this phone.' },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: CHANNEL },
    });
  },
  cancel: (id) => Notifications.cancelScheduledNotificationAsync(id),
};

const ensureChannel = () =>
  Notifications.setNotificationChannelAsync(CHANNEL, {
    name: 'Backup reminders',
    importance: Notifications.AndroidImportance.DEFAULT,
  });
