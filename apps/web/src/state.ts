import { create } from 'zustand'
import { persist } from 'zustand/middleware'

type Preferences = { theme: 'dark' | 'light'; toggleTheme: () => void; sound: boolean; toggleSound: () => void }
export const usePreferences = create<Preferences>()(persist(
  set => ({
    theme: 'light', toggleTheme: () => set(state => ({ theme: state.theme === 'dark' ? 'light' : 'dark' })),
    sound: false, toggleSound: () => set(state => ({ sound: !state.sound })),
  }),
  { name: 'quiz-preferences' },
))
