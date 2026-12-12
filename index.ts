import { defineBackgroundNotificationTask } from './src/utils/notifications';

// Register background notification action task before Expo Router initializes
defineBackgroundNotificationTask();

import 'expo-router/entry';
