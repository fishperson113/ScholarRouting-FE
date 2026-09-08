import { useState, useRef, useEffect } from 'react';
import {
  MessageCircle,
  X,
  ChevronDown,
  Settings,
  Check,
  Zap,
  Sparkles,
  History,
  MessageSquarePlus,
} from 'lucide-react';
import { cn } from '@/utils/cn';
import { useUser } from '@/lib/auth';
import { useNavigate } from 'react-router';
import { paths } from '@/config/paths';
import { ChatAgentActivity, Message } from './chatbox-base';
import { ChatboxBasic } from './chatbox-basic';
import { ChatboxPro } from './chatbox-pro';
import {
  ChatbotPlan,
  createChatRunId,
  createChatThreadId,
  runChatAgent,
  ScholarshipRecommendation,
} from '@/lib/chat-agent';
import './chatbot.css';

const CHATBOT_STORAGE_KEY = 'chatbot_state';

export function Chatbot() {
  const user = useUser();
  const navigate = useNavigate();
  
  // Helper function to get initial welcome message
  const getWelcomeMessage = (): Message[] => {
    const welcomeText = user.data 
      ? `Hi ${user.data.displayName || 'there'}! 👋 I'm so happy to help you find suitable scholarships.`
      : 'Hi there! 👋 I\'m your scholarship assistant. I can help you find scholarships even as a guest, but sign in for personalized recommendations!';
    
    return [
      {
        id: '1',
        text: welcomeText,
        sender: 'bot',
        timestamp: new Date(),
      },
    ];
  };

  // Helper function to check if stored data belongs to current user
  const isValidStoredData = (saved: any): boolean => {
    const currentUserId = user.data?.uid || 'guest';
    const storedUserId = saved.userId;
    
    // For guest users, always start fresh (don't use stored data)
    if (currentUserId === 'guest' || currentUserId.startsWith('guest_')) {
      return false;
    }
    
    // For authenticated users, check if the stored data belongs to them
    return storedUserId === currentUserId;
  };
  
  // Initialize state from localStorage
  const [isOpen, setIsOpen] = useState(() => {
    try {
      const saved = localStorage.getItem(CHATBOT_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (isValidStoredData(parsed)) {
          return parsed.isOpen;
        }
      }
    } catch {
      // Ignore errors
    }
    return false;
  });
  
  const [showPlanSelection, setShowPlanSelection] = useState(() => {
    try {
      const saved = localStorage.getItem(CHATBOT_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (isValidStoredData(parsed)) {
          return parsed.showPlanSelection;
        }
      }
    } catch {
      // Ignore errors
    }
    return false;
  });
  
  const [selectedPlan, setSelectedPlan] = useState<ChatbotPlan | null>(() => {
    try {
      const saved = localStorage.getItem(CHATBOT_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (isValidStoredData(parsed)) {
          return parsed.selectedPlan;
        }
      }
    } catch {
      // Ignore errors
    }
    return null;
  });

  const [threadId, setThreadId] = useState(() => {
    try {
      const saved = localStorage.getItem(CHATBOT_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (isValidStoredData(parsed) && typeof parsed.threadId === 'string') {
          return parsed.threadId;
        }
      }
    } catch {
      // Ignore malformed local state.
    }
    return createChatThreadId();
  });
  
  const [isMinimized, setIsMinimized] = useState(() => {
    try {
      const saved = localStorage.getItem(CHATBOT_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (isValidStoredData(parsed)) {
          return parsed.isMinimized;
        }
      }
    } catch {
      // Ignore errors
    }
    return false;
  });
  
  const [messages, setMessages] = useState<Message[]>(() => {
    try {
      const saved = localStorage.getItem(CHATBOT_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (isValidStoredData(parsed) && parsed.messages && Array.isArray(parsed.messages)) {
          return parsed.messages.map((msg: any) => ({
            ...msg,
            timestamp: new Date(msg.timestamp),
          }));
        }
      }
    } catch (error) {
      console.error('Failed to load messages from localStorage:', error);
    }
    
    // Return welcome message (fresh start for guests or if no valid data)
    return getWelcomeMessage();
  });
  
  const [inputValue, setInputValue] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [loadingStage, setLoadingStage] = useState(0);
  const [agentActivity, setAgentActivity] = useState<ChatAgentActivity>({
    stage: 'idle',
    label: 'AG-UI agent ready',
    eventCount: 0,
  });
  const [useProfile, setUseProfile] = useState(() => {
    try {
      const saved = localStorage.getItem(CHATBOT_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (isValidStoredData(parsed)) {
          return parsed.useProfile ?? false;
        }
      }
    } catch {
      // Ignore errors
    }
    return false;
  });
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const currentQueryRef = useRef<string>('');
  const activeRequestIdRef = useRef(0);
  const pendingRecommendationsRef = useRef(new Map<string, ScholarshipRecommendation[]>());

  // Save state to localStorage whenever it changes
  useEffect(() => {
    try {
      const currentUserId = user.data?.uid || 'guest';
      const state = {
        userId: currentUserId,
        isOpen,
        showPlanSelection,
        selectedPlan,
        threadId,
        isMinimized,
        messages,
        useProfile,
      };
      localStorage.setItem(CHATBOT_STORAGE_KEY, JSON.stringify(state));
    } catch (error) {
      console.error('Failed to save chatbot state:', error);
    }
  }, [isOpen, showPlanSelection, selectedPlan, threadId, isMinimized, messages, useProfile, user.data?.uid]);

  // Clear chat history when user changes
  useEffect(() => {
    const currentUserId = user.data?.uid || 'guest';
    
    try {
      const saved = localStorage.getItem(CHATBOT_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        const storedUserId = parsed.userId;
        
        // If user has changed or current user is guest, reset chat
        if (storedUserId !== currentUserId || currentUserId === 'guest' || currentUserId.startsWith('guest_')) {
          setMessages(getWelcomeMessage());
          setInputValue('');
          setIsThinking(false);
          setLoadingStage(0);
          setAgentActivity({ stage: 'idle', label: 'AG-UI agent ready', eventCount: 0 });
          setUseProfile(false);
          setThreadId(createChatThreadId());
          activeRequestIdRef.current += 1;
          
          // Clear any ongoing requests
          if (abortControllerRef.current) {
            abortControllerRef.current.abort();
            abortControllerRef.current = null;
          }
        }
      }
    } catch (error) {
      console.error('Failed to check user change:', error);
    }
  }, [user.data?.uid]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const handleStop = () => {
    activeRequestIdRef.current += 1;
    pendingRecommendationsRef.current.clear();
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsThinking(false);
    setLoadingStage(0);
    setAgentActivity({ stage: 'idle', label: 'AG-UI agent ready', eventCount: 0 });
    
    // Restore the original query to the input field for editing
    setInputValue(currentQueryRef.current);
    currentQueryRef.current = '';
    
    // Add a message indicating the request was stopped
    const stopMessage: Message = {
      id: Date.now().toString(),
      text: 'Request stopped by user.',
      sender: 'bot',
      timestamp: new Date(),
    };
    setMessages(prev => [...prev, stopMessage]);
  };

  const handlePlanSelect = (plan: ChatbotPlan) => {
    setSelectedPlan(plan);
    setShowPlanSelection(false);
  };

  const handleQuickReply = (reply: string) => {
    const newMessage: Message = {
      id: Date.now().toString(),
      text: reply,
      sender: 'user',
      timestamp: new Date(),
    };
    setMessages(prev => [...prev, newMessage]);
    sendBotRequest(reply); 
  };

  const handleViewScholarshipDetails = (scholarshipId: string) => {
    navigate(paths.app.scholarshipDetail.getHref(scholarshipId));
  };

  const handleAskScholarship = (scholarshipName: string) => {
    const newMessage: Message = {
      id: Date.now().toString(),
      text: "Tell me more about " + scholarshipName,
      sender: 'user',
      timestamp: new Date(),
    };
    setMessages(prev => [...prev, newMessage]);
    sendBotRequest(scholarshipName);
  };

  const handleScholarshipNameClick = (scholarshipName: string, scholarshipId?: string) => {
    if (scholarshipId) {
      return;
    }
    handleAskScholarship(scholarshipName);
  };

  const handleNewChat = () => {
    activeRequestIdRef.current += 1;
    pendingRecommendationsRef.current.clear();
    // Reset messages to initial welcome message
    setMessages(getWelcomeMessage());
    setThreadId(createChatThreadId());
    // Clear input
    setInputValue('');
    // Reset thinking state
    setIsThinking(false);
    setLoadingStage(0);
    setAgentActivity({ stage: 'idle', label: 'AG-UI agent ready', eventCount: 0 });
    // Clear any ongoing requests
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  };
  
  const sendBotRequest = async (query: string) => {
    if (isThinking) return;

    const requestId = activeRequestIdRef.current + 1;
    activeRequestIdRef.current = requestId;
    currentQueryRef.current = query;
    setIsThinking(true);
    setLoadingStage(1);
    setAgentActivity({ stage: 'connecting', label: 'Opening an AG-UI run…', eventCount: 1 });

    abortControllerRef.current = new AbortController();

    const isCurrentRequest = () => activeRequestIdRef.current === requestId;
    let streamErrorMessage: string | undefined;

    try {
      await runChatAgent({
        threadId,
        runId: createChatRunId(),
        query,
        plan: selectedPlan ?? 'basic',
        useProfile: selectedPlan === 'pro' && Boolean(user.data) && useProfile,
        signal: abortControllerRef.current.signal,
        onRunStarted: () => {
          if (isCurrentRequest()) {
            setLoadingStage(1);
            setAgentActivity(prev => ({
              ...prev,
              stage: 'connecting',
              label: 'Run started · waiting for agent events',
              eventCount: prev.eventCount + 1,
            }));
          }
        },
        onToolCallStarted: () => {
          if (isCurrentRequest()) {
            setLoadingStage(2);
            setAgentActivity(prev => ({
              ...prev,
              stage: 'retrieving',
              label: 'Searching scholarships with agent tools…',
              toolName: 'search_scholarships',
              eventCount: prev.eventCount + 1,
            }));
          }
        },
        onTextStarted: (messageId) => {
          if (!isCurrentRequest()) return;
          setLoadingStage(4);
          setAgentActivity(prev => ({
            ...prev,
            stage: 'writing',
            label: 'Agent is streaming the answer…',
            eventCount: prev.eventCount + 1,
          }));
          const recommendations = pendingRecommendationsRef.current.get(messageId)
            ?? pendingRecommendationsRef.current.get('__latest__');
          pendingRecommendationsRef.current.delete(messageId);
          pendingRecommendationsRef.current.delete('__latest__');
          setMessages(prev => {
            if (prev.some(message => message.id === messageId)) return prev;
            return [...prev, {
              id: messageId,
              text: '',
              sender: 'bot',
              timestamp: new Date(),
              scholarships: recommendations,
              scholarship_names: recommendations?.map(scholarship => scholarship.name),
            }];
          });
        },
        onTextContent: (messageId, text) => {
          if (!isCurrentRequest()) return;
          setAgentActivity(prev => ({
            ...prev,
            stage: 'writing',
            label: 'Receiving answer chunks in real time…',
            eventCount: prev.eventCount + 1,
          }));
          setMessages(prev => prev.map(message => message.id === messageId
            ? { ...message, text }
            : message,
          ));
        },
        onRecommendations: (messageId, scholarships) => {
          if (!isCurrentRequest()) return;
          setAgentActivity(prev => ({
            ...prev,
            stage: 'writing',
            label: `${scholarships.length} scholarship recommendations received`,
            eventCount: prev.eventCount + 1,
          }));
          setMessages(prev => {
            const targetId = messageId ?? [...prev].reverse()
              .find(message => message.sender === 'bot')?.id;
            if (!targetId || !prev.some(message => message.id === targetId)) {
              pendingRecommendationsRef.current.set(messageId ?? '__latest__', scholarships);
              return prev;
            }
            return prev.map(message => message.id === targetId
              ? {
                  ...message,
                  scholarships,
                  scholarship_names: scholarships.map(scholarship => scholarship.name),
                }
              : message,
            );
          });
        },
        onRunFinished: () => {
          if (isCurrentRequest()) {
            setLoadingStage(0);
            setAgentActivity(prev => ({
              ...prev,
              stage: 'complete',
              label: 'Run finished · response ready',
              eventCount: prev.eventCount + 1,
            }));
          }
        },
        onRunError: (message) => {
          streamErrorMessage = message;
          if (isCurrentRequest()) {
            setAgentActivity(prev => ({
              ...prev,
              stage: 'error',
              label: message,
              eventCount: prev.eventCount + 1,
            }));
          }
        },
      });
    } catch (error: any) {
      if (error?.name === 'AbortError' || !isCurrentRequest()) {
        return;
      }
      
      console.error('Error sending message to chatbot:', error);
      
      const errorResponse: Message = {
        id: (Date.now() + 1).toString(),
        text: streamErrorMessage || 'Sorry, I encountered an error. Please try again later.',
        sender: 'bot',
        timestamp: new Date(),
      };
      setAgentActivity(prev => ({
        ...prev,
        stage: 'error',
        label: streamErrorMessage || 'The agent run could not be completed.',
      }));
      setMessages(prev => [...prev, errorResponse]);
    } finally {
      if (isCurrentRequest()) {
        setIsThinking(false);
        setLoadingStage(0);
        abortControllerRef.current = null;
        currentQueryRef.current = '';
      }
    }
  }
  
  const handleSend = () => {
    if (!inputValue.trim() || isThinking) return;

    const userMessage: Message = {
      id: Date.now().toString(),
      text: inputValue,
      sender: 'user',
      timestamp: new Date(),
    };

    const query = inputValue;
    setMessages(prev => [...prev, userMessage]);
    setInputValue('');
    sendBotRequest(query);
  };


  if (!isOpen) {
    return (
      <div className="chatbot-floating-button-container fixed right-6 z-50 group" style={{ bottom: 'calc(1.5rem + 30px)' }}>
        {/* Tooltip */}
        <div className="absolute bottom-20 right-0 opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity duration-200 max-sm:hidden">
          <div className="bg-white px-6 py-5 rounded-3xl shadow-xl border border-gray-100 min-w-[320px]">
            <div className="flex items-start gap-3 mb-6">
              <div className="w-16 h-16 rounded-full flex items-center justify-center flex-shrink-0 overflow-hidden">
                <img src="/Logo.png" alt="ScholarBot Logo" className="w-full h-full object-cover" />
              </div>
              <div className="flex-1">
                <div className="text-blue-500 font-semibold text-lg mb-2">ScholarBot Chat</div>
                <div className="text-gray-600 text-sm leading-relaxed">
                  👋 Hi, I am your assistant to help you choose suitable scholarships
                </div>
              </div>
            </div>
            <div className="space-y-3 flex flex-col items-end">
              <button
                onClick={() => {
                  setIsOpen(true);
                  setShowPlanSelection(true);
                }}
                className="py-2.5 px-6 bg-white hover:bg-purple-600 text-purple-600 hover:text-white border-2 border-purple-600 hover:border-purple-600 text-sm font-medium rounded-full transition-all duration-200 pointer-events-auto"
              >
                Schedule a consultation
              </button>
              <button
                onClick={() => {
                  setIsOpen(true);
                  setShowPlanSelection(true);
                }}
                className="py-2.5 px-6 bg-white hover:bg-purple-600 text-purple-600 hover:text-white border-2 border-purple-600 hover:border-purple-600 text-sm font-medium rounded-full transition-all duration-200 pointer-events-auto"
              >
                Contact for a quote
              </button>
              <button
                onClick={() => {
                  setIsOpen(true);
                  setShowPlanSelection(true);
                }}
                className="py-2.5 px-6 bg-white hover:bg-purple-600 text-purple-600 hover:text-white border-2 border-purple-600 hover:border-purple-600 text-sm font-medium rounded-full transition-all duration-200 pointer-events-auto"
              >
                Consultation support
              </button>
            </div>
            {/* Arrow pointing down to the button */}
            <div className="absolute bottom-[-8px] right-6 w-0 h-0 border-l-[8px] border-l-transparent border-r-[8px] border-r-transparent border-t-[8px] border-t-white"></div>
            <div className="absolute bottom-[-9px] right-6 w-0 h-0 border-l-[9px] border-l-transparent border-r-[9px] border-r-transparent border-t-[9px] border-t-gray-100"></div>
          </div>
        </div>
        
        <button
          onClick={() => {
            setIsOpen(true);
            setShowPlanSelection(true);
          }}
          className="w-14 h-14 bg-purple-600 hover:bg-purple-700 text-white rounded-full shadow-lg flex items-center justify-center transition-all duration-300 hover:scale-110"
          aria-label="Open chat"
        >
          <MessageCircle className="w-6 h-6" />
        </button>
      </div>
    );
  }

  // Plan Selection Screen
  if (showPlanSelection) {
    return (
      <div className="scholarship-routing-chat-pro-container fixed right-6 z-50" style={{ bottom: 'calc(1.5rem + 30px)' }}>
        <div className="scholarship-routing-chat-pro bg-white rounded-lg shadow-2xl w-[460px] flex flex-col">
          {/* Header */}
          <div className="bg-gradient-to-r from-blue-900 to-blue-800 text-white p-4 rounded-t-lg flex items-center justify-between">
            <div className="flex items-center space-x-3">
              <div className="w-10 h-10 rounded-full flex items-center justify-center overflow-hidden">
                <img src="/Logo_white.png" alt="SR Logo" className="w-full h-full object-contain" />
              </div>
              <div>
                <div className="font-semibold">Choose Your Plan</div>
                <div className="text-sm text-blue-200">Select a plan to start chatting</div>
              </div>
            </div>
            <button
              onClick={() => {
                setIsOpen(false);
                setShowPlanSelection(false);
              }}
              className="p-1 hover:bg-blue-700 rounded transition-colors"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Plan Options */}
          <div className="p-6 space-y-4">
            {/* Basic Plan */}
            <button
              onClick={() => handlePlanSelect('basic')}
              className="w-full text-left p-5 border-2 border-gray-200 rounded-lg hover:border-blue-500 hover:shadow-md transition-all group"
            >
              <div className="flex items-start justify-between">
                <div className="flex-1">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center space-x-2">
                      <Zap className="w-5 h-5 text-blue-600" />
                      <h3 className="text-lg font-bold text-gray-900">Basic</h3>
                    </div>
                    <div className="text-right">
                      <div className="text-3xl font-bold text-gray-900">Free</div>
                      <div className="text-sm text-gray-500">0 VND/month</div>
                    </div>
                  </div>
                  <p className="text-sm text-gray-600 mb-3">
                    Suitable for answering quick and simple questions.
                  </p>
                  <div className="space-y-1">
                    <div className="flex items-center text-sm text-gray-700">
                      <Check className="w-4 h-4 text-green-600 mr-2" />
                      <span>Limited to 10 queries</span>
                    </div>
                  </div>
                </div>
                <div className="ml-4 opacity-0 group-hover:opacity-100 transition-opacity">
                  <div className="w-8 h-8 bg-blue-600 rounded-full flex items-center justify-center">
                    <Check className="w-5 h-5 text-white" />
                  </div>
                </div>
              </div>
            </button>

            {/* Pro Plan */}
            <button
              onClick={() => handlePlanSelect('pro')}
              className="w-full text-left p-5 border-2 border-purple-300 bg-gradient-to-br from-purple-50 to-blue-50 rounded-lg hover:border-purple-500 hover:shadow-md transition-all group relative overflow-hidden"
            >
              <div className="absolute top-2 right-2">
              </div>
              <div className="flex items-start justify-between">
                <div className="flex-1">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center space-x-2">
                      <Sparkles className="w-5 h-5 text-purple-600" />
                      <h3 className="text-lg font-bold text-gray-900">Pro</h3>
                    </div>
                    <div className="text-right">
                      <div className="text-3xl font-bold text-purple-600">130.000₫</div>
                      <div className="text-sm font-semibold text-purple-500">($5) /month</div>
                    </div>
                  </div>
                  <p className="text-sm text-gray-600 mb-3">
                    Advanced features for comprehensive scholarship search.
                  </p>
                  <div className="space-y-1">
                    <div className="flex items-center text-sm text-gray-700">
                      <Check className="w-4 h-4 text-green-600 mr-2" />
                      <span>Unlimited basic queries</span>
                    </div>
                    <div className="flex items-center text-sm text-gray-700">
                      <Check className="w-4 h-4 text-green-600 mr-2" />
                      <span>100 advanced queries per day</span>
                    </div>
                    <div className="flex items-center text-sm text-gray-700">
                      <Check className="w-4 h-4 text-green-600 mr-2" />
                      <span>Integrate personal information</span>
                    </div>
                    <div className="flex items-center text-sm text-gray-700">
                      <Check className="w-4 h-4 text-green-600 mr-2" />
                      <span>Internet Search for latest info</span>
                    </div>
                    <div className="flex items-center text-sm text-gray-700">
                      <Check className="w-4 h-4 text-green-600 mr-2" />
                      <span>Support CV upload for analysis</span>
                    </div>
                  </div>
                </div>
                <div className="ml-4 opacity-0 group-hover:opacity-100 transition-opacity">
                  <div className="w-8 h-8 bg-purple-600 rounded-full flex items-center justify-center">
                    <Check className="w-5 h-5 text-white" />
                  </div>
                </div>
              </div>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="scholarship-routing-chat-pro-container fixed right-6 z-50" style={{ bottom: 'calc(1.5rem + 30px)' }}>
      <div
        className={cn(
          'scholarship-routing-chat-pro bg-white rounded-lg shadow-2xl transition-all duration-300',
          isMinimized ? 'w-96 h-24' : 'w-[460px] h-[600px]',
          'flex flex-col'
        )}
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-blue-900 to-blue-800 text-white p-4 rounded-t-lg flex items-center justify-between">
          <div className="flex items-center space-x-3 flex-1 min-w-0">
            {/* Avatar - Complete Circle Logo */}
            <div className="w-12 h-12 bg-white rounded-full flex items-center justify-center flex-shrink-0 overflow-hidden p-1">
              <img src="/Logo.png" alt="SR Logo" className="w-full h-full object-contain" />
            </div>
            
            {/* Name and Status */}
            <div className="flex-1 min-w-0">
              {/* Badge at the top */}
              {selectedPlan && (
                <div className="mb-1">
                  <span className={cn(
                    "text-xs font-bold px-2.5 py-0.5 rounded-full inline-block",
                    selectedPlan === 'pro' 
                      ? "bg-purple-500 text-white" 
                      : "bg-blue-500 text-white"
                  )}>
                    {selectedPlan.toUpperCase()}
                  </span>
                </div>
              )}
              
              {/* Title - Split into 2 lines */}
              <div className="font-semibold text-base leading-snug">
                <div>Chat with</div>
                <div>Scholarship Routing Bot</div>
              </div>
              
              {/* Status - Only show when not minimized */}
              {!isMinimized && (
                <div className="mt-1 flex items-center gap-1.5 text-xs text-blue-200">
                  <span className={cn(
                    'h-1.5 w-1.5 rounded-full',
                    isThinking ? 'animate-pulse bg-cyan-300' : agentActivity.stage === 'error' ? 'bg-rose-300' : 'bg-emerald-300',
                  )} />
                  <span>{isThinking ? agentActivity.label : agentActivity.stage === 'error' ? 'Agent needs attention' : 'AG-UI agent online'}</span>
                </div>
              )}
            </div>
          </div>

          {/* Header Actions */}
          <div className="flex items-center space-x-2">
            <button
              onClick={() => setIsMinimized(!isMinimized)}
              className="p-1 hover:bg-blue-700 rounded transition-colors"
              aria-label="Minimize"
            >
              <ChevronDown className={cn('w-5 h-5 transition-transform', isMinimized && 'rotate-180')} />
            </button>
            <button
              onClick={handleNewChat}
              className="p-1 hover:bg-blue-700 rounded transition-colors"
              aria-label="New Chat"
              title="New Chat"
            >
              <MessageSquarePlus className="w-5 h-5" />
            </button>
            <button
              onClick={() => {
                // TODO: Implement chat history functionality
                console.log('Show chat history');
              }}
              className="p-1 hover:bg-blue-700 rounded transition-colors"
              aria-label="Chat History"
              title="Chat History"
            >
              <History className="w-5 h-5" />
            </button>
            <button
              onClick={() => setShowPlanSelection(true)}
              className="p-1 hover:bg-blue-700 rounded transition-colors"
              aria-label="Change Plan"
              title="Change Plan"
            >
              <Settings className="w-5 h-5" />
            </button>
            <button
              onClick={() => setIsOpen(false)}
              className="p-1 hover:bg-blue-700 rounded transition-colors"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {!isMinimized && (
          <>
            {selectedPlan === 'basic' ? (
              <ChatboxBasic
                messages={messages}
                inputValue={inputValue}
                isThinking={isThinking}
                loadingStage={loadingStage}
                messagesEndRef={messagesEndRef}
                onInputChange={setInputValue}
                onSend={handleSend}
                onStop={handleStop}
                onQuickReply={handleQuickReply}
                onViewScholarshipDetails={handleViewScholarshipDetails}
                onAskScholarship={handleAskScholarship}
                onScholarshipNameClick={handleScholarshipNameClick}
                agentActivity={agentActivity}
              />
            ) : (
              <ChatboxPro
                messages={messages}
                inputValue={inputValue}
                isThinking={isThinking}
                loadingStage={loadingStage}
                messagesEndRef={messagesEndRef}
                onInputChange={setInputValue}
                onSend={handleSend}
                onStop={handleStop}
                onQuickReply={handleQuickReply}
                onViewScholarshipDetails={handleViewScholarshipDetails}
                onAskScholarship={handleAskScholarship}
                onScholarshipNameClick={handleScholarshipNameClick}
                agentActivity={agentActivity}
                useProfile={useProfile}
                onUseProfileChange={setUseProfile}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}
