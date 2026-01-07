import * as React from 'react';
import { type ToolUIPart } from 'ai';
import {weatherTool} from "./mastra/tools/weather-tool"

import {
  PromptInput,
  PromptInputBody,
  PromptInputTextarea,
} from '@/components/ai-elements/prompt-input';

import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from '@/components/ai-elements/conversation';

import {
  Message,
  MessageContent,
  MessageResponse
} from '@/components/ai-elements/message';

import {
  Tool,
  ToolHeader,
  ToolContent,
  ToolInput,
  ToolOutput,
} from '@/components/ai-elements/tool';

import { MastraClient } from "@mastra/client-js";
import type { ChunkType } from "@mastra/core/stream";
import { nanoid } from 'nanoid';

const mastraClient = new MastraClient({
  baseUrl: "http://localhost:4111/",
});

const agent = mastraClient.getAgent("weather-agent");

interface MessagePart {
  type: string;
  text?: string;
  toolName?: string;
  input?: Record<string, unknown>;
  output?: unknown;
  state?: string;
  errorText?: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  parts: MessagePart[];
}

export default function App() {
  const [input, setInput] = React.useState<string>('');
  const [messages, setMessages] = React.useState<ChatMessage[]>([]);
  const [status, setStatus] = React.useState<'ready' | 'streaming'>('ready');

  const handleSubmit = async () => {
    if (!input.trim() || status === 'streaming') return;

    const userMessage: ChatMessage = {
      id: nanoid(),
      role: 'user',
      parts: [{ type: 'text', text: input }]
    };

    setMessages(prev => [...prev, userMessage]);
    setInput('');
    setStatus('streaming');

    const assistantMessage: ChatMessage = {
      id: nanoid(),
      role: 'assistant',
      parts: []
    };

    setMessages(prev => [...prev, assistantMessage]);

    try {
      const stream = await agent.stream(input, {
        clientTools: {weatherTool}
      });

      let currentTextPart: MessagePart | null = null;
      const toolCalls = new Map<string, MessagePart>();

      await stream.processDataStream({
        onChunk: async (chunk: ChunkType) => {
          if (chunk.type === 'text-delta') {
            if (!currentTextPart) {
              currentTextPart = { type: 'text', text: chunk.payload.text };
              setMessages(prev => {
                const updated = [...prev];
                const lastMsg = updated[updated.length - 1];
                lastMsg.parts = [...lastMsg.parts, currentTextPart!];
                return updated;
              });
            } else {
              currentTextPart.text = (currentTextPart.text || '') + chunk.payload.text;
              setMessages(prev => [...prev]);
            }
          } else if (chunk.type === 'tool-call') {
            const toolPart: MessagePart = {
              type: 'tool-call',
              toolName: chunk.payload.toolName,
              input: chunk.payload.args,
              state: 'calling'
            };
            toolCalls.set(chunk.payload.toolCallId || chunk.payload.toolName, toolPart);
            currentTextPart = null;
            setMessages(prev => {
              const updated = [...prev];
              const lastMsg = updated[updated.length - 1];
              lastMsg.parts = [...lastMsg.parts, toolPart];
              return updated;
            });
          } else if (chunk.type === 'tool-result') {
            const toolPart = toolCalls.get(chunk.payload.toolCallId || '');
            if (toolPart) {
              toolPart.output = chunk.payload.result;
              toolPart.state = 'output-available';
              setMessages(prev => [...prev]);
            }
          }
        }
      });
    } catch (error) {
      console.error('Error streaming:', error);
    } finally {
      setStatus('ready');
    }
  };

  return (
    <div className="max-w-4xl mx-auto p-6 relative size-full h-screen">
      <div className="flex flex-col h-full">
        <Conversation className="h-full">
          <ConversationContent>
            {messages.map((message) => (
              <div key={message.id}>
                {message.parts?.map((part, i) => {
                  if (part.type === 'text') {
                    return (
                      <Message
                        key={`${message.id}-${i}`}
                        from={message.role}>
                          <MessageContent>
                            <MessageResponse>{part.text}</MessageResponse>
                          </MessageContent>
                      </Message>
                    );
                  }

                  if (part.type?.startsWith('tool-')) {
                    return (
                      <Tool key={`${message.id}-${i}`}>
                        <ToolHeader
                          type={(part as ToolUIPart).type}
                          state={(part as ToolUIPart).state || 'output-available'}
                          className="cursor-pointer"
                        />
                        <ToolContent>
                          <ToolInput input={(part as ToolUIPart).input || {}} />
                          <ToolOutput
                            output={(part as ToolUIPart).output}
                            errorText={(part as ToolUIPart).errorText}
                          />
                        </ToolContent>
                      </Tool>
                    );
                  }

                  return null;
                })}
              </div>
            ))}
            <ConversationScrollButton />
          </ConversationContent>
        </Conversation>
        <PromptInput onSubmit={handleSubmit} className="mt-20">
          <PromptInputBody>
            <PromptInputTextarea
              onChange={(e) => setInput(e.target.value)}
              className="md:leading-10"
              value={input}
              placeholder="Ask about the weather..."
              disabled={status !== 'ready'}
            />
          </PromptInputBody>
        </PromptInput>
      </div>
    </div>
  );
}
