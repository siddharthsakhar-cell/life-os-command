import { createApp } from './app';
import { config } from './config';
import { startReminderScheduler } from './services/notifications';

const app = createApp();

app.listen(config.port, () => {
  console.log(`[Personal Command OS] Backend listening on http://localhost:${config.port}`);
  startReminderScheduler();
});
