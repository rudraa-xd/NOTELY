import { router } from 'expo-router';
import { IconButton } from '@/design-system';

export const SearchAction = () => (
  <IconButton icon="search" label="Search everything" onPress={() => router.push('/search')} />
);
