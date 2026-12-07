import { Route, Routes } from 'react-router';
import { Shell } from './components/Shell.tsx';
import { paths, patterns } from './lib/routes.ts';
import { AgentsPage } from './pages/AgentsPage.tsx';
import { BillingPage } from './pages/BillingPage.tsx';
import { ChannelsPage } from './pages/ChannelsPage.tsx';
import { ConversationsPage } from './pages/ConversationsPage.tsx';
import { GuidedWizardPage } from './pages/GuidedWizardPage.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { LivePage } from './pages/LivePage.tsx';
import { NotFoundPage } from './pages/NotFoundPage.tsx';
import { PacksPage } from './pages/PacksPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';
import { TranscriptPage } from './pages/TranscriptPage.tsx';
import { UnsharedPage } from './pages/UnsharedPage.tsx';

export function App() {
  return (
    <Routes>
      {/* The live call takes the whole window, so it sits outside the shell. */}
      <Route path={patterns.live} element={<LivePage />} />
      <Route element={<Shell />}>
        <Route index element={<HomePage />} />
        <Route path={paths.agents} element={<AgentsPage />} />
        <Route path={paths.packs} element={<PacksPage />} />
        <Route path={paths.channels} element={<ChannelsPage />} />
        <Route path={paths.billing} element={<BillingPage />} />
        <Route path={paths.wizard} element={<GuidedWizardPage />} />
        <Route path={paths.conversations} element={<ConversationsPage />} />
        <Route path={patterns.conversation} element={<TranscriptPage />} />
        <Route path={patterns.unshared} element={<UnsharedPage />} />
        <Route path={paths.settings} element={<SettingsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
