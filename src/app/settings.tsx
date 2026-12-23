import { useContext } from 'react';
import { EraseContext } from '@/features/settings/ui/erase-context';
import { SettingsScreen } from '@/features/settings/ui/settings-screen';

export default function Route() {
  return <SettingsScreen onErase={useContext(EraseContext)} />;
}
