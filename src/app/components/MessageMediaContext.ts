import { createContext, useContext } from 'react';

export type MessageMedia = {
  senderId?: string;
  senderName?: string;
  avatarUrl?: string;
  timestamp?: number;
};
export const MessageMediaContext = createContext<MessageMedia>({});
export const useMessageMedia = () => useContext(MessageMediaContext);
