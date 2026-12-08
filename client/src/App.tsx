import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { AppProvider } from './context/AppContext';
import { ApprovalsPage } from './pages/ApprovalsPage';
import { DailyPage } from './pages/DailyPage';
import { GeminiNotesPage } from './pages/GeminiNotesPage';
import { HomePage } from './pages/HomePage';
import { MemoryVaultPage } from './pages/MemoryVaultPage';
import { NotesPage } from './pages/NotesPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { OrdersPage } from './pages/OrdersPage';
import { SettingsPage } from './pages/SettingsPage';
import { TasksPage } from './pages/TasksPage';
import { VideoSavesPage } from './pages/VideoSavesPage';

export const App: React.FC = () => {
  return (
    <BrowserRouter>
      <AppProvider>
        <AppShell>
          <Routes>
            <Route path="/" element={<Navigate to="/daily" replace />} />
            <Route path="/daily" element={<DailyPage />} />
            <Route path="/tasks" element={<TasksPage />} />
            <Route path="/notes" element={<NotesPage />} />
            <Route path="/orders" element={<OrdersPage />} />
            <Route path="/home" element={<HomePage />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/home/memory" element={<MemoryVaultPage />} />
            <Route path="/home/gemini-notes" element={<GeminiNotesPage />} />
            <Route path="/home/video-saves" element={<VideoSavesPage />} />
            <Route path="/home/approvals" element={<ApprovalsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/daily" replace />} />
          </Routes>
        </AppShell>
      </AppProvider>
    </BrowserRouter>
  );
};

export default App;
