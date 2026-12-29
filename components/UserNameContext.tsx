'use client';

import { createContext, useContext } from 'react';

const UserNameContext = createContext('');

export function UserNameProvider({ name, children }: { name: string; children: React.ReactNode }) {
  return <UserNameContext.Provider value={name}>{children}</UserNameContext.Provider>;
}

export const useUserName = () => useContext(UserNameContext);
