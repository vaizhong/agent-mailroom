export const googleMcpUrl = "https://gmailmcp.googleapis.com/mcp/v1";
export const googleReadScope = "https://www.googleapis.com/auth/gmail.readonly";
export const googleDraftScope =
  "https://www.googleapis.com/auth/gmail.drafts.create";

export interface GoogleSession {
  session: string;
  mailbox: string;
  expires: number;
  drafts: boolean;
}
export type GoogleOperation =
  | { type: "search"; query: string }
  | { type: "thread"; threadId: string }
  | {
      type: "draft";
      threadId: string;
      messageId: string;
      confirmedTo: string;
      subject: string;
      text: string;
    };
export interface GoogleMessage {
  id: string;
  sender: string;
  subject: string;
  text: string;
  conflict: boolean;
}
export type GoogleResult =
  | {
      type: "prompt";
      ticket: string;
      message: string;
      question: string;
      allow: string;
      deny: string;
    }
  | {
      type: "search";
      items: {
        threadId: string;
        sender: string;
        subject: string;
        snippet: string;
      }[];
    }
  | {
      type: "thread";
      threadId: string;
      items: GoogleMessage[];
      replyTo: string | null;
    }
  | { type: "draft"; id: string; threadId: string }
  | { type: "denied" };
