import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useMsal, useIsAuthenticated, MsalProvider } from "@azure/msal-react"; 
import { PublicClientApplication, InteractionStatus } from "@azure/msal-browser";

// Components
import Clock from './components/Clock';
import SchedulePage from './components/SchedulePage';
import BookingPage from './components/BookingPage';
import OccupancySensor from './components/OccupancySensor';
import ExtendMeetingPage from './components/ExtendMeetingPage';
import CameraHost from './components/CameraHost'; 
import { supabase } from './supabaseClient';

// Global configurations
const USE_SIMULATOR = false; // 👈 Set to false for live Outlook production data. The simulator UI will automatically destroy itself.

const msalConfig = {
  auth: {
    clientId: "10126d5f-6b01-491d-9eb1-2d1b27298605",
    authority: "https://login.microsoftonline.com/common",
    redirectUri: window.location.origin,
  },
  cache: {
    cacheLocation: "localStorage",
    storeAuthStateInCookie: true,
  }
};

const msalInstance = new PublicClientApplication(msalConfig);

const getCheckInWindow = (meeting) => {
  const meetingStart = new Date(`${meeting.booking_date}T${meeting.start_time}:00`);
  const createdAt = meeting.created_at ? new Date(meeting.created_at) : null;
  const createdAfterStart = createdAt && !Number.isNaN(createdAt.getTime()) && createdAt > meetingStart;
  const windowStart = createdAfterStart
    ? createdAt
    : new Date(meetingStart.getTime() - 5 * 60000);
  const deadlineBase = createdAfterStart ? createdAt : meetingStart;

  return {
    start: windowStart,
    end: new Date(deadlineBase.getTime() + 5 * 60000)
  };
};

const calculateExtendedEndDateTime = (meeting, hours, minutes) => {
  const endDate = meeting?.end_date || meeting?.booking_date;
  if (!endDate || !meeting.end_time) return null;

  const [year, month, day] = endDate.split('-').map(Number);
  const [endHour, endMinute] = meeting.end_time.split(':').map(Number);
  if (![year, month, day, endHour, endMinute].every(Number.isFinite)) return null;

  const newEnd = new Date(year, month - 1, day, endHour, endMinute);
  newEnd.setMinutes(newEnd.getMinutes() + hours * 60 + minutes);

  const pad = value => String(value).padStart(2, '0');
  return `${newEnd.getFullYear()}-${pad(newEnd.getMonth() + 1)}-${pad(newEnd.getDate())}` +
    `T${pad(newEnd.getHours())}:${pad(newEnd.getMinutes())}:00`;
};

// --- INNER APP LOGIC (Consumes MSAL Context Safely) ---
function AppContent({ isMsalInitialized, isPresentationMode }) {
  // --- ROUTING: Check if this device should be the camera ---
  const queryParams = new URLSearchParams(window.location.search);
  const isCameraMode = queryParams.get('mode') === 'camera';

  // State
  const { instance, inProgress } = useMsal();
  const isAuthenticated = useIsAuthenticated();
  const [currentPage, setCurrentPage] = useState('dashboard');
  const [room, setRoom] = useState(null);
  const [isPersonDetected, setIsPersonDetected] = useState(null);
  const [isAuthResolving, setIsAuthResolving] = useState(true);

  // Core App States
  const [currentTime, setCurrentTime] = useState(new Date());
  const [bookings, setBookings] = useState([]);
  const [hasCheckedIn, setHasCheckedIn] = useState(false);
  const [showToast, setShowToast] = useState(false);
  const [presentationNotice, setPresentationNotice] = useState('');
  const [resumedBreakDate, setResumedBreakDate] = useState(null);
  const [presentationCancelledMeetingIds, setPresentationCancelledMeetingIds] = useState([]);

  // Extend Page State
  const [extendHours, setExtendHours] = useState(0);
  const [extendMinutes, setExtendMinutes] = useState(30);
  const [isExtending, setIsExtending] = useState(false);

  const lastActiveMeetingIdRef = useRef(null);
  const emptyMinuteChecksRef = useRef(0);
  const cancellationRequestedForRef = useRef(null);

  // Simulated status for testing purposes (can be toggled to 'STARTING_SOON', 'IN_USE', 'BREAK')
  const [simulatedStatus, setSimulatedStatus] = useState(isPresentationMode ? 'AVAILABLE' : 'IN_USE');
  const [presentationMode, setPresentationMode] = useState('AVAILABLE');
  const [presentationMeetingStartAt, setPresentationMeetingStartAt] = useState(null);
  const [presentationMeetingEndAt, setPresentationMeetingEndAt] = useState(null);
  const [presentationDemoMeeting, setPresentationDemoMeeting] = useState(null);

  const statusConfigs = {
    AVAILABLE: {
      text: "AVAILABLE",
      bgStyle: "from-[#30D158] to-[#0C3E1E]",
      textSize: "md:text-[8rem] xl:text-[9.5rem]",
      subtext: "Until 10:30 AM",
      meeting: {
        id: "presentation-next",
        booking_date: new Date().toISOString().split('T')[0],
        title: "Product Planning",
        start_time: "10:30",
        end_time: "11:00",
        is_private: false,
        users: { full_name: "Jordan Lee" }
      }
    },
    STARTING_SOON: {
      text: "STARTING SOON",
      bgStyle: "from-[#FFD60A] to-[#3D2800]",
      textSize: "text-[clamp(3rem,8vw,7.5rem)]",
      subtext: "",
      countdown: { 
        label: "Next meeting will start in", 
        primary: "04", 
        primaryLabel: "Minutes", 
        secondary: "12", 
        secondaryLabel: "Seconds",
        highlightSecondary: true
      },
      meeting: {
        id: "mock-1",
        booking_date: new Date().toISOString().split('T')[0],
        title: "Weekly Sync & Alignment",
        start_time: "05:30",
        end_time: "06:00",
        is_private: false,
        users: { full_name: "Sarah Jenkins" }
      }
    },
    IN_USE: {
      text: "IN USE",
      bgStyle: "from-[#FF3B30] to-[#5E0B08]",
      textSize: "md:text-[8rem] xl:text-[9.5rem]",
      subtext: "",
      countdown: { 
        label: "Meeting will end in", 
        primary: "00", 
        primaryLabel: "Hours", 
        secondary: "18", 
        secondaryLabel: "Minutes",
        highlightSecondary: false
      },
      meeting: {
        id: "mock-2",
        booking_date: new Date().toISOString().split('T')[0],
        title: "Design Review & Retro",
        start_time: "05:00",
        end_time: "05:30",
        is_private: false,
        users: { full_name: "Alex Rivera" }
      }
    },
    BREAK: {
      text: "BREAK",
      bgStyle: "from-[#007AFF] to-[#002D6C]", 
      textSize: "md:text-[8rem] xl:text-[9.5rem]",
      subtext: "",
      countdown: { 
        label: "Break ends when meeting ends in", 
        primary: "00", 
        primaryLabel: "Hours", 
        secondary: "14", 
        secondaryLabel: "Minutes",
        highlightSecondary: false
      },
      meeting: {
        id: "mock-3",
        booking_date: new Date().toISOString().split('T')[0],
        title: "Scheduled Team Coffee Break",
        start_time: "03:00",
        end_time: "03:30",
        is_private: false,
        users: { full_name: "Operations Team" }
      }
    }
  };

  // Get token helper for Graph API calls
  const getOutlookToken = useCallback(async () => {
    const account = instance.getActiveAccount() || instance.getAllAccounts()[0];
    if (!account) return null;
    const request = {
      scopes: ["Calendars.ReadWrite", "User.Read"],
      account: account,
    };
    try {
      const response = await instance.acquireTokenSilent(request);
      return response.accessToken;
    } catch (err) {
      console.warn("Silent token fallback routing active...", err);
      return null;
    }
  }, [instance]);
  
  // --- MICROSOFT UPFRONT AUTHENTICATION LOGIC ---
  useEffect(() => {
    if (!isMsalInitialized) return;
    if (inProgress !== InteractionStatus.None) return;
    
    const accounts = instance.getAllAccounts();

    if (accounts.length > 0) {
      if (!instance.getActiveAccount()) {
        instance.setActiveAccount(accounts[0]);
      }
      setIsAuthResolving(false);
      return; 
    }

    if (!isAuthenticated && accounts.length === 0) {
      instance.loginRedirect({
        scopes: ["Calendars.ReadWrite", "User.Read"]
      }).catch(err => {
        console.error("Redirect login failed to initiate:", err);
      });
    } else {
      setIsAuthResolving(false);
    }
  }, [instance, isMsalInitialized, inProgress, isAuthenticated]);

  useEffect(() => {
    const interval = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(interval);
  }, []);

  const formatTime = (timeStr) => {
    if (!timeStr) return "";
    const [hours, minutes] = timeStr.split(':').map(Number);
    const ampm = hours >= 12 ? 'PM' : 'AM';
    const displayHours = hours % 12 || 12;
    const displayMinutes = minutes.toString().padStart(2, '0');
    return `${displayHours}:${displayMinutes} ${ampm}`;
  };

  const timeToMinutes = (tStr) => {
    if (!tStr) return 0;
    const [h, m] = tStr.split(':').map(Number);
    return h * 60 + m;
  };

  const timeStrings = useMemo(() => {
    return {
      timeStr: currentTime.toTimeString().split(' ')[0],
      dateStr: (() => {
        const d = currentTime;
        const pad = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      })()
    };
  }, [currentTime]);

  const isBreakActive = useMemo(() => {
    const nowMinutes = timeToMinutes(timeStrings.timeStr);
    const breakStart = 15 * 60;     
    const breakEnd = 15 * 60 + 30;  
    const isInScheduledBreak = nowMinutes >= breakStart && nowMinutes < breakEnd;
    return isInScheduledBreak && resumedBreakDate !== timeStrings.dateStr;
  }, [timeStrings.timeStr, timeStrings.dateStr, resumedBreakDate]);

  const fetchBookings = useCallback(async () => {
    if (!room?.email) return; 
    const token = await getOutlookToken();
    if (!token) return;

    const localTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const today = new Date(currentTime);
    
    const startLocal = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0, 0);
    const endLocal = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59, 999);

    const pad = (num) => String(num).padStart(2, '0');
    const formatLocalISO = (d) => 
      `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

    const startStr = formatLocalISO(startLocal);
    const endStr = formatLocalISO(endLocal);
    
    try {
      const response = await fetch(
        `https://graph.microsoft.com/v1.0/me/calendarView?startDateTime=${startStr}&endDateTime=${endStr}&$orderby=start/dateTime`,
        {
          headers: {
            "Authorization": `Bearer ${token}`,
            "Prefer": `outlook.timezone="${localTimezone}"`
          }
        }
      );

      if (response.ok) {
        const data = await response.json();
        const normalized = (data.value || [])
          .map(event => {
            const rawStart = event.start.dateTime.split('T')[1] || '';
            const rawEnd = event.end.dateTime.split('T')[1] || '';
            const requiredAttendees = (event.attendees || []).filter(a => a.type === 'required');
            const attendeeNames = requiredAttendees
              .map(a => a.emailAddress?.name || a.emailAddress?.address)
              .filter(Boolean)
              .join(', ');
            const displayName = attendeeNames
              || event.organizer?.emailAddress?.name
              || event.organizer?.emailAddress?.address
              || 'Unknown';

            return {
              id: event.id,
              booking_date: event.start.dateTime.split('T')[0],
              start_time: rawStart.substring(0, 5),
              end_date: event.end.dateTime.split('T')[0],
              end_time: rawEnd.substring(0, 5),
              created_at: event.createdDateTime,
              title: event.subject || 'No Title',
              is_private: event.sensitivity === 'private',
              users: { full_name: displayName }
            };
          })
          .filter(b => {
            const pad = (n) => String(n).padStart(2, '0');
            const d = new Date(currentTime);
            const localDate = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
            return b.booking_date === localDate;
          })
          .sort((a, b) => {
            const [aH, aM] = a.start_time.split(':').map(Number);
            const [bH, bM] = b.start_time.split(':').map(Number);
            return (aH * 60 + aM) - (bH * 60 + bM);
          });

        setBookings(normalized);
      }
    } catch (error) {
      console.error("Error synchronization with live Outlook graph records:", error);
    }
  }, [room?.email, currentTime, getOutlookToken]);

  useEffect(() => {
    const fetchRoomData = async () => {
      try {
        const { data, error } = await supabase
          .from('rooms')
          .select('*')
          .eq('name', 'Gee Room')
          .single();
        if (error) throw error;
        setRoom(data);
      } catch (error) {
        console.error("Error fetching room data:", error.message);
      }
    };
    fetchRoomData();
  }, []);

  useEffect(() => {
    if (room?.email) {
      fetchBookings();
      const pollInterval = setInterval(fetchBookings, 30000);
      return () => clearInterval(pollInterval);
    }
  }, [room?.email, fetchBookings]);

  const presentationBookings = useMemo(() => (
    isPresentationMode
      ? bookings.filter(booking => !presentationCancelledMeetingIds.includes(booking.id))
      : bookings
  ), [bookings, isPresentationMode, presentationCancelledMeetingIds]);

  // --- KIOSK STATE LOGIC MATCHES LIVE ARRAY HOOKS ---
  const kioskState = useMemo(() => {
    const nowMinutes = timeToMinutes(timeStrings.timeStr);

    const active = presentationBookings.find(b => {
      if (b.booking_date !== timeStrings.dateStr) return false;
      const start = timeToMinutes(b.start_time);
      const end = timeToMinutes(b.end_time);
      return nowMinutes >= start && nowMinutes < end;
    });

    const nextAhead = presentationBookings.find(b => {
      if (b.booking_date !== timeStrings.dateStr) return false;
      return timeToMinutes(b.start_time) > nowMinutes;
    });

    if (active) {
      const totalEndMinutes = timeToMinutes(active.end_time);
      const diffMins = Math.max(0, totalEndMinutes - nowMinutes);
      
      const displayHrs = Math.floor(diffMins / 60).toString().padStart(2, '0');
      const displayMins = (diffMins % 60).toString().padStart(2, '0');

      if (isBreakActive) {
        return {
          meetingToDisplay: active,
          activeMeeting: active,
          status: {
            text: "BREAK",
            bgStyle: "from-[#007AFF] to-[#002D6C]", 
            textSize: "md:text-[8rem] xl:text-[9.5rem]",
            subtext: "",
            countdown: { 
              label: "Break ends when meeting ends in", 
              primary: displayHrs, 
              primaryLabel: "Hours", 
              secondary: displayMins, 
              secondaryLabel: "Minutes",
              highlightSecondary: false
            }
          }
        };
      }

      return {
        meetingToDisplay: active, 
        activeMeeting: active, 
        status: {
          text: "IN USE",
          bgStyle: "from-[#FF3B30] to-[#5E0B08]",
          textSize: "md:text-[8rem] xl:text-[9.5rem]",
          subtext: "",
          countdown: { 
            label: "Meeting will end in", 
            primary: displayHrs, 
            primaryLabel: "Hours", 
            secondary: displayMins, 
            secondaryLabel: "Minutes",
            highlightSecondary: false
          }
        }
      };
    } 
    
    if (nextAhead) {
      const minutesUntilNext = timeToMinutes(nextAhead.start_time) - nowMinutes;
      if (minutesUntilNext <= 5 && minutesUntilNext >= 0) {
        const [targetH, targetM] = nextAhead.start_time.split(':').map(Number);
        const targetDate = new Date(currentTime);
        targetDate.setHours(targetH, targetM, 0, 0);
        
        const diffMs = targetDate - currentTime;
        const totalSeconds = Math.max(0, Math.floor(diffMs / 1000));
        const displayMins = Math.floor(totalSeconds / 60).toString().padStart(2, '0');
        const displaySecs = (totalSeconds % 60).toString().padStart(2, '0');

        return {
          meetingToDisplay: nextAhead,
          activeMeeting: null,
          nextMeeting: nextAhead,
          status: {
            text: "STARTING SOON",
            bgStyle: "from-[#FFD60A] to-[#3D2800]",
            textSize: "md:text-[6rem] xl:text-[7.5rem]",
            subtext: "",
            countdown: { 
              label: "Next meeting will start in", 
              primary: displayMins, 
              primaryLabel: "Minutes", 
              secondary: displaySecs, 
              secondaryLabel: "Seconds",
              highlightSecondary: true
            }
          }
        };
      }
    }

    return {
      meetingToDisplay: nextAhead || null,
      activeMeeting: null,
      status: {
        text: "AVAILABLE",
        subtext: nextAhead ? `Until ${formatTime(nextAhead.start_time)}` : "For the rest of the day",
        bgStyle: "from-[#30D158] to-[#0C3E1E]",
        textSize: "md:text-[8rem] xl:text-[9.5rem]"
      }
    };
  }, [presentationBookings, timeStrings, currentTime, isBreakActive]);

  useEffect(() => {
    if (
      isPresentationMode &&
      presentationMode === 'AVAILABLE' &&
      kioskState.status.text === 'STARTING SOON'
    ) {
      setPresentationMode('AUTO');
    }
  }, [isPresentationMode, presentationMode, kioskState.status.text]);

  const presentationNextMeeting = useMemo(() => {
    const nowMinutes = timeToMinutes(timeStrings.timeStr);
    return presentationBookings.find(booking =>
      booking.booking_date === timeStrings.dateStr &&
      timeToMinutes(booking.start_time) > nowMinutes
    ) || null;
  }, [presentationBookings, timeStrings]);

  const futureMeetingsCount = useMemo(() => {
    const nowMinutes = timeToMinutes(timeStrings.timeStr);
    return presentationBookings.filter(booking =>
      booking.booking_date === timeStrings.dateStr &&
      timeToMinutes(booking.start_time) > nowMinutes
    ).length;
  }, [presentationBookings, timeStrings]);

  // --- OVERRIDE ROUTER WITH DEV DYNAMIC STATES ---
  const useSimulatedStatus = USE_SIMULATOR || (isPresentationMode && presentationMode !== 'AUTO');
  const presentationDemoMeetingStarted = isPresentationMode &&
    presentationMode === 'STARTING_SOON' &&
    presentationMeetingStartAt &&
    currentTime >= presentationMeetingStartAt;
  const effectiveSimulatedStatus = presentationDemoMeetingStarted ? 'IN_USE' : simulatedStatus;
  const simulatedMeeting = presentationDemoMeeting ||
    statusConfigs[effectiveSimulatedStatus]?.meeting ||
    statusConfigs.IN_USE.meeting;
  const currentStatus = isPresentationMode && presentationMode !== 'AUTO' && effectiveSimulatedStatus === 'AVAILABLE'
    ? {
      ...statusConfigs.AVAILABLE,
      subtext: presentationNextMeeting
        ? `Until ${formatTime(presentationNextMeeting.start_time)}`
        : 'For the rest of the day'
    }
    : useSimulatedStatus
      ? {
        ...statusConfigs[effectiveSimulatedStatus],
        ...(isPresentationMode && effectiveSimulatedStatus === 'STARTING_SOON' && presentationMeetingStartAt
          ? {
            countdown: {
              ...statusConfigs.STARTING_SOON.countdown,
              primary: String(Math.floor(Math.max(0, presentationMeetingStartAt - currentTime) / 60000)).padStart(2, '0'),
              secondary: String(Math.floor((Math.max(0, presentationMeetingStartAt - currentTime) % 60000) / 1000)).padStart(2, '0')
            }
          }
          : {}),
        ...(isPresentationMode && effectiveSimulatedStatus === 'IN_USE' && presentationMeetingEndAt
          ? {
            countdown: {
              ...statusConfigs.IN_USE.countdown,
              primary: String(Math.floor(Math.max(0, presentationMeetingEndAt - currentTime) / 60000)).padStart(2, '0'),
              primaryLabel: 'Minutes',
              secondary: String(Math.floor((Math.max(0, presentationMeetingEndAt - currentTime) % 60000) / 1000)).padStart(2, '0'),
              secondaryLabel: 'Seconds'
            }
          }
          : {})
      }
      : kioskState.status;
  const activeMeeting = useSimulatedStatus
    ? (effectiveSimulatedStatus === 'IN_USE' || effectiveSimulatedStatus === 'BREAK' ? simulatedMeeting : null)
    : kioskState.activeMeeting;
  const meetingToDisplay = isPresentationMode && presentationMode !== 'AUTO' && effectiveSimulatedStatus === 'AVAILABLE'
    ? presentationNextMeeting
    : useSimulatedStatus
      ? simulatedMeeting
      : kioskState.meetingToDisplay;
  const nextMeeting = useSimulatedStatus
    ? (effectiveSimulatedStatus === 'STARTING_SOON' ? simulatedMeeting : null)
    : kioskState.nextMeeting;

  const currentTargetMeeting = activeMeeting || nextMeeting;
  const extendedEndDateTime = activeMeeting
    ? calculateExtendedEndDateTime(activeMeeting, extendHours, extendMinutes)
    : null;
  
  const checkInWindow = useMemo(() => {
    if (!currentTargetMeeting) return false;
    if (
      isPresentationMode &&
      presentationMeetingStartAt &&
      ['STARTING_SOON', 'IN_USE'].includes(presentationMode)
    ) {
      return {
        start: new Date(presentationMeetingStartAt.getTime() - 5 * 60000),
        end: new Date(presentationMeetingStartAt.getTime() + 5 * 60000)
      };
    }
    return getCheckInWindow(currentTargetMeeting);
  }, [currentTargetMeeting, isPresentationMode, presentationMeetingStartAt, presentationMode]);

  const isWithinCheckInWindow = useMemo(() => {
    if (!checkInWindow) return false;
    const { start, end } = checkInWindow;
    return currentTime >= start && currentTime <= end;
  }, [checkInWindow, currentTime]);

  const isLastFiveMinutes = useMemo(() => {
    if (isPresentationMode && effectiveSimulatedStatus === 'IN_USE') return true;
    if (currentStatus?.text !== "IN USE" || !activeMeeting) return false;
    const nowMins = timeToMinutes(timeStrings.timeStr);
    const endMins = timeToMinutes(activeMeeting.end_time);
    const remaining = endMins - nowMins;
    return remaining > 0 && remaining <= 5;
  }, [currentStatus, activeMeeting, timeStrings.timeStr, isPresentationMode, effectiveSimulatedStatus]);

  useEffect(() => {
    if (currentTargetMeeting?.id !== lastActiveMeetingIdRef.current) {
      lastActiveMeetingIdRef.current = currentTargetMeeting?.id || null;
      setHasCheckedIn(false);
      emptyMinuteChecksRef.current = 0;
      cancellationRequestedForRef.current = null;
    }
  }, [currentTargetMeeting]);

  const handleCancelGhostMeeting = useCallback(async (meetingId) => {
    if (!meetingId) return;
    if (isPresentationMode) {
      setPresentationCancelledMeetingIds(previousIds => (
        previousIds.includes(meetingId) ? previousIds : [...previousIds, meetingId]
      ));
      setHasCheckedIn(false);
      setSimulatedStatus('AVAILABLE');
      setPresentationMode('AVAILABLE');
      setPresentationNotice('Room remained empty — demo meeting auto-cancelled');
      setShowToast(true);
      setTimeout(() => setShowToast(false), 3500);
      return;
    }

    console.warn(`Meeting ended or ghost detected (${meetingId}). Cleaning up calendar.`);
    const token = await getOutlookToken();
    if (!token) return;

    try {
      const response = await fetch(`https://graph.microsoft.com/v1.0/me/events/${meetingId}`, {
        method: "DELETE",
        headers: { "Authorization": `Bearer ${token}` }
      });

      if (response.ok) {
        setBookings(prev => prev.filter(b => b.id !== meetingId));
        setHasCheckedIn(false);
      }
    } catch (error) {
      console.error("Failed executing ghost cancellation callback against Graph framework:", error);
    }
  }, [getOutlookToken, isPresentationMode]);

  const handleResumeMeeting = () => {
    if (isPresentationMode) {
      setSimulatedStatus('IN_USE');
      setPresentationMode('IN_USE');
      return;
    }
    setResumedBreakDate(timeStrings.dateStr);
  };

  const handleExtendMeeting = async () => {
    if (!activeMeeting) return;
    if (isPresentationMode) {
      setPresentationMode('IN_USE');
      setSimulatedStatus('IN_USE');
      setCurrentPage('dashboard');
      return;
    }
    setIsExtending(true);

    const token = await getOutlookToken();
    if (!token) {
      setIsExtending(false);
      return;
    }

    try {
      if (!extendedEndDateTime) {
        throw new Error("Unable to calculate the extended meeting end time.");
      }

      const response = await fetch(`https://graph.microsoft.com/v1.0/me/events/${activeMeeting.id}`, {
        method: "PATCH",
        headers: {
          "Authorization": `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          end: {
            dateTime: extendedEndDateTime,
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
          }
        })
      });

      if (response.ok) {
        setShowToast(true);
        setTimeout(() => setShowToast(false), 3000);
        await fetchBookings();
        setCurrentPage('dashboard');
      } else {
        const errorDetails = await response.json();
        console.error("Failed to patch Outlook event extending session timeline:", errorDetails);
      }
    } catch (error) {
      console.error("Failed to make target dynamic calendar changes on Graph layer:", error);
    } finally {
      setIsExtending(false);
    }
  };

  const handleEndMeetingEarly = async () => {
    if (!activeMeeting) return;
    if (isPresentationMode) {
      setPresentationMode('AVAILABLE');
      setSimulatedStatus('AVAILABLE');
      return;
    }

    const token = await getOutlookToken();
    if (!token) return;

    try {
      const pad = (num) => String(num).padStart(2, '0');
      const d = new Date(currentTime);
      const nowTimeStr = `${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
      const targetEndDateTimeLocal = `${activeMeeting.booking_date}T${nowTimeStr}`;

      // 1. Update Microsoft Graph (Patch Outlook Event End Time)
      const response = await fetch(`https://graph.microsoft.com/v1.0/me/events/${activeMeeting.id}`, {
        method: "PATCH",
        headers: {
          "Authorization": `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          end: {
            dateTime: targetEndDateTimeLocal,
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
          }
        })
      });

      if (response.ok) {
        // 2. Sync room status to Supabase if needed
        if (room?.id) {
          await supabase
            .from('rooms')
            .update({ is_occupied: false, updated_at: new Date() })
            .eq('id', room.id);
        }

        // 3. Show confirmation feedback & refresh state
        setShowToast(true);
        setTimeout(() => setShowToast(false), 3000);
        await fetchBookings();
      } else {
        const errorDetails = await response.json();
        console.error("Failed to end meeting early in Outlook:", errorDetails);
      }
    } catch (error) {
      console.error("Failed executing end meeting early callback:", error);
    }
  };

  const activeMeetingId = isPresentationMode
    ? (['STARTING SOON', 'IN USE'].includes(currentStatus.text) ? currentTargetMeeting?.id : null)
    : activeMeeting?.id;
  useEffect(() => {
    if (
      !activeMeetingId ||
      !hasCheckedIn ||
      (isPresentationMode && currentStatus.text !== 'IN USE') ||
      (!isPresentationMode && isBreakActive) ||
      isPersonDetected === null
    ) {
      emptyMinuteChecksRef.current = 0;
      return;
    }

    if (isPersonDetected) {
      emptyMinuteChecksRef.current = 0;
      cancellationRequestedForRef.current = null;
      return;
    }

    const occupancyCheckInterval = setInterval(() => {
      emptyMinuteChecksRef.current += 1;
      if (
        emptyMinuteChecksRef.current >= 5 &&
        cancellationRequestedForRef.current !== activeMeetingId
      ) {
        cancellationRequestedForRef.current = activeMeetingId;
        handleCancelGhostMeeting(activeMeetingId);
      }
    }, 60000);

    return () => clearInterval(occupancyCheckInterval);
  }, [activeMeetingId, hasCheckedIn, isPersonDetected, isBreakActive, isPresentationMode, currentStatus.text, handleCancelGhostMeeting]);

  const showCheckInButton = isWithinCheckInWindow && !hasCheckedIn;
  const isOccupancyTrackedMeeting = Boolean(activeMeeting) ||
    (isPresentationMode && currentStatus.text === 'STARTING SOON' && Boolean(nextMeeting));
  const showEmptyRoomWarning = isOccupancyTrackedMeeting &&
    hasCheckedIn &&
    isPersonDetected === false &&
    (!isPresentationMode || currentStatus.text === 'IN USE') &&
    (isPresentationMode || !isBreakActive);
  const showRoomWarning = showEmptyRoomWarning ||
    (showCheckInButton && (
      isPresentationMode || (!isBreakActive && isPersonDetected === false)
    ));

  const warningLabelText = useMemo(() => {
    if (!showRoomWarning || !currentTargetMeeting) return "";
    
    if (showEmptyRoomWarning) {
      const remainingMinutes = Math.max(0, 5 - emptyMinuteChecksRef.current);
      return `Room is empty. Auto-cancelling in ${remainingMinutes} ${remainingMinutes === 1 ? 'minute' : 'minutes'}.`;
    }

    if (showCheckInButton) {
      const { end: checkInDeadline } = checkInWindow;
      const minutesLeftToCheckIn = Math.max(
        0,
        Math.ceil((checkInDeadline.getTime() - currentTime.getTime()) / 60000)
      );

      if (minutesLeftToCheckIn === 0) {
        return `Please check in within less than a minute to save your booking!`;
      }
      return `Please check in within ${minutesLeftToCheckIn} ${minutesLeftToCheckIn === 1 ? 'minute' : 'minutes'} to save your booking.`;
    }
    return "";
  }, [showRoomWarning, showEmptyRoomWarning, showCheckInButton, currentTime, checkInWindow]);

  const handleOccupancyChange = useCallback((isOccupied) => {
    setIsPersonDetected(isOccupied);
    if (isOccupied && !hasCheckedIn && isWithinCheckInWindow) {
      setHasCheckedIn(true);
      if (isPresentationMode) {
        setPresentationNotice('Occupancy detected — automatically checked in');
        setShowToast(true);
        setTimeout(() => setShowToast(false), 3500);
      }
    }
  }, [hasCheckedIn, isPresentationMode, isWithinCheckInWindow]);

  const handleCheckIn = async () => {
    setHasCheckedIn(true);
    if (isPresentationMode) setPresentationNotice('Checked in successfully');
    setShowToast(true);
    setTimeout(() => setShowToast(false), 3000);
  };

  const actionButtonClass =
    'group relative bg-white/10 hover:bg-white/20 border border-white/20 p-5 rounded-[1.75rem] md:w-56 flex flex-row items-center justify-center gap-3 transition-all duration-300 hover:border-white/40 shadow-2xl whitespace-nowrap backdrop-blur-xl h-16 md:h-20';
  const scheduleButtonClass = `${actionButtonClass} md:w-80 z-10`;

  const renderStatusDisplay = () => (
    <div className="w-full max-w-full text-center flex flex-col items-center justify-center overflow-hidden px-4">
      <h2 className={`leading-none tracking-tight font-black text-white drop-shadow-2xl select-none uppercase whitespace-nowrap max-w-full w-full block ${
        currentStatus.text === 'STARTING SOON'
          ? 'text-[clamp(3rem,8vw,7.5rem)]'
          : `text-6xl ${currentStatus.textSize}`
      }`}>
        {currentStatus.text}
      </h2>

      {currentStatus.countdown && (
        <div className="mt-4 md:mt-6 flex flex-col items-center animate-fade-in">
          <p className="text-white/60 text-lg md:text-2xl font-semibold uppercase tracking-widest mb-2">
            {currentStatus.countdown.label}
          </p>
          <div className="flex items-center gap-5 text-white font-black drop-shadow-2xl">
            <div className="flex flex-col items-center">
              <span className="text-6xl md:text-8xl tracking-tight leading-none">
                {currentStatus.countdown.primary}
              </span>
              <span className="text-xs md:text-sm uppercase tracking-wider text-white/40 mt-1">
                {currentStatus.countdown.primaryLabel}
              </span>
            </div>
            <span className="text-6xl md:text-8xl leading-none text-white/30 -translate-y-2">:</span>
            <div className="flex flex-col items-center">
              <span className={`text-6xl md:text-8xl tracking-tight leading-none ${currentStatus.countdown.highlightSecondary ? 'text-amber-400' : 'text-white'}`}>
                {currentStatus.countdown.secondary}
              </span>
              <span className="text-xs md:text-sm uppercase tracking-wider text-white/40 mt-1">
                {currentStatus.countdown.secondaryLabel}
              </span>
            </div>
          </div>
        </div>
      )}

      {currentStatus.subtext && (
        <div className="mt-4 text-2xl md:text-4xl text-white/90 font-light tracking-wide max-w-full w-full mx-auto drop-shadow-md">
          {currentStatus.subtext}
        </div>
      )}
    </div>
  );

  const renderUpcomingMeetingCard = () => {
    const isActive = meetingToDisplay === activeMeeting;
    return (
      <div className="bg-white/10 border border-white/20 p-6 md:p-8 rounded-[2.5rem] w-full max-w-5xl flex flex-row items-center gap-6 md:gap-10 text-left transition-all duration-300 shadow-2xl backdrop-blur-xl overflow-hidden mt-6 md:mt-10 animate-fade-in">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="size-16 md:size-24 text-white/90 flex-shrink-0">
          <path d="M4.5 4.5a3 3 0 0 0-3 3v9a3 3 0 0 0 3 3h8.25a3 3 0 0 0 3-3v-9a3 3 0 0 0-3-3H4.5ZM19.94 18.75l-2.69-2.69V7.94l2.69-2.69c.944-.945 2.56-.276 2.56 1.06v11.38c0 1.336-1.616 2.005-2.56 1.06Z" />
        </svg>

        <div className="flex flex-col min-w-0 flex-1 justify-center gap-1.5 overflow-hidden">
          <h3 className="text-xs md:text-base font-semibold text-white/50 uppercase tracking-wider">
            {isActive ? 'Current Meeting:' : 'Next Meeting:'}
          </h3>

          <h4 className="text-2xl md:text-4xl font-bold text-white tracking-tight leading-tight truncate block max-w-full">
            {meetingToDisplay.is_private ? 'Private Meeting' : meetingToDisplay.title}
          </h4>

          <div className="flex flex-row gap-6 items-center flex-wrap md:flex-nowrap text-white font-medium mt-1">
            <div className="flex flex-row items-center gap-2.5 shrink-0 text-white/90">
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="size-6 md:size-7 text-white/70">
                <path fillRule="evenodd" d="M12 2.25c-5.385 0-9.75 4.365-9.75 9.75s4.365 9.75 9.75 9.75 9.75-4.365 9.75-9.75S17.385 2.25 12 2.25ZM12.75 6a.75.75 0 0 0-1.5 0v6c0 .414.336.75.75.75h4.5a.75.75 0 0 0 0-1.5h-3.75V6Z" clipRule="evenodd" />
              </svg>
              <span className="text-lg md:text-2xl font-light">
                {formatTime(meetingToDisplay.start_time)} - {formatTime(meetingToDisplay.end_time)}
              </span>
            </div>

            <span className="hidden md:inline text-white/20 text-2xl font-thin">|</span>

            <div className="flex flex-row items-center gap-2.5 min-w-0 text-white/90">
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="size-6 md:size-7 text-white/70">
                <path fillRule="evenodd" d="M7.5 6a4.5 4.5 0 1 1 9 0 4.5 4.5 0 0 1-9 0ZM3.751 20.105a8.25 8.25 0 0 1 16.498 0 .75.75 0 0 1-.437.695A18.683 18.683 0 0 1 12 22.5c-2.786 0-5.433-.608-7.812-1.7a.75.75 0 0 1-.437-.695Z" clipRule="evenodd" />
              </svg>
              <span className="text-lg md:text-2xl font-light truncate">
                {meetingToDisplay.users?.full_name || 'Organizer'}
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderEmptyMeetingCard = () => (
    <div className="bg-white/5 border border-white/10 p-6 rounded-[2.5rem] w-full max-w-5xl flex flex-row items-center gap-6 text-left shadow-xl backdrop-blur-md mt-6 md:mt-10 animate-fade-in">
      <div className="p-4 rounded-2xl bg-gradient-to-br from-emerald-400 to-green-600 shadow-lg shadow-green-500/20 flex-shrink-0">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="size-10 text-white">
          <path d="M4.5 4.5a3 3 0 0 0-3 3v9a3 3 0 0 0 3 3h8.25a3 3 0 0 0 3-3v-9a3 3 0 0 0-3-3H4.5ZM19.94 18.75l-2.69-2.69V7.94l2.69-2.69c.944-.945 2.56-.276 2.56 1.06v11.38c0 1.336-1.616 2.005-2.56 1.06Z" />
        </svg>
      </div>
      <div className="flex flex-col min-w-0 flex-1 gap-1">
        <h3 className="text-xs md:text-sm font-semibold text-white/50 uppercase tracking-wider">Next Meeting:</h3>
        <h4 className="text-xl md:text-3xl font-light text-white/40">No Upcoming Meetings Scheduled</h4>
      </div>
    </div>
  );

  const renderHeader = (theme = 'white') => {
    const isDark = theme === "black";
    const titleColor = isDark ? "text-black" : "text-white";
    const subtitleColor = isDark ? "text-black" : "text-slate-200/80";
    const iconColor = isDark ? "text-black" : "text-white/30";

    const bgWrapperClass = isDark 
      ? "bg-white -mx-10 -mt-10 px-10 py-8 border-b border-slate-100" 
      : "bg-transparent pb-4";

    return (
      <div className={`flex flex-row justify-between items-center z-10 shrink-0 ${bgWrapperClass}`}>
        <div className="min-w-0">
          <h1 className={`text-3xl md:text-5xl font-bold tracking-tight truncate ${titleColor}`}>
            {room?.name || "Loading..."}
          </h1>
          <p className={`text-lg md:text-3xl font-light flex items-center gap-3 mt-1.5 ${subtitleColor}`}>
            <svg 
              xmlns="http://www.w3.org/2000/svg" 
              fill="none" 
              viewBox="0 0 24 24" 
              strokeWidth={2} 
              stroke="currentColor" 
              className={`size-6 md:size-9 shrink-0 ${iconColor}`}
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 0 0 2.625.372 9.337 9.337 0 0 0 4.121-.952 4.125 4.125 0 0 0-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 0 1 8.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0 1 11.964-3.07M12 6.375a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0Zm8.25 2.25a2.625 2.625 0 1 1-5.25 0 2.625 2.625 0 0 1 5.25 0Z" />
            </svg>    
            <span className="truncate">{room?.capacity || 0} People</span>
          </p>
        </div>
        <div className="shrink-0 scale-110 md:scale-150 origin-right translate-x-2">
          <Clock textColor={theme} />
        </div>
      </div>
    );
  };

  const presentationModes = [
    { key: 'AVAILABLE', label: 'Available', color: 'green' },
    { key: 'STARTING_SOON', label: 'Starting soon', color: 'amber' },
    { key: 'IN_USE', label: 'In use', color: 'red' },
    { key: 'BREAK', label: 'Break', color: 'blue' },
    { key: 'EXTEND', label: 'Extend meeting', color: 'indigo' }
  ];
  const presentationNavColors = {
    green: {
      bar: 'border-emerald-300/25 bg-emerald-950/90',
      active: 'bg-emerald-400 text-emerald-950',
      idle: 'text-emerald-100/70 hover:bg-emerald-400/15 hover:text-white'
    },
    amber: {
      bar: 'border-amber-300/25 bg-amber-950/90',
      active: 'bg-amber-300 text-amber-950',
      idle: 'text-amber-100/70 hover:bg-amber-300/15 hover:text-white'
    },
    red: {
      bar: 'border-red-300/25 bg-red-950/90',
      active: 'bg-red-400 text-red-950',
      idle: 'text-red-100/70 hover:bg-red-400/15 hover:text-white'
    },
    blue: {
      bar: 'border-blue-300/25 bg-blue-950/90',
      active: 'bg-blue-400 text-blue-950',
      idle: 'text-blue-100/70 hover:bg-blue-400/15 hover:text-white'
    },
    indigo: {
      bar: 'border-indigo-300/25 bg-indigo-950/90',
      active: 'bg-indigo-300 text-indigo-950',
      idle: 'text-indigo-100/70 hover:bg-indigo-300/15 hover:text-white'
    }
  };
  const activePresentationMode = presentationMode === 'AUTO'
    ? kioskState.status.text.replace(' ', '_')
    : presentationDemoMeetingStarted
      ? 'IN_USE'
      : presentationMode;
  const selectedPresentationMode = presentationModes.find(mode => mode.key === activePresentationMode);
  const presentationColors = presentationNavColors[selectedPresentationMode?.color || 'green'];

  const selectPresentationMode = (mode) => {
    setPresentationMode(mode);
    setCurrentPage(mode === 'EXTEND' ? 'extend' : 'dashboard');
    setSimulatedStatus(mode === 'EXTEND' ? 'IN_USE' : mode);
    if (['STARTING_SOON', 'IN_USE'].includes(mode)) {
      const meetingStartAt = new Date(currentTime);
      if (mode === 'STARTING_SOON') {
        meetingStartAt.setTime(meetingStartAt.getTime() + 5 * 60000);
      }
      const meetingEndAt = new Date(meetingStartAt.getTime() + 6 * 60000);
      const pad = value => String(value).padStart(2, '0');
      const localDate = date =>
        `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
      const localTime = date => `${pad(date.getHours())}:${pad(date.getMinutes())}`;
      const demoMeeting = statusConfigs[mode].meeting;

      setPresentationMeetingStartAt(meetingStartAt);
      setPresentationMeetingEndAt(meetingEndAt);
      setPresentationDemoMeeting({
        ...demoMeeting,
        booking_date: localDate(meetingStartAt),
        start_time: localTime(meetingStartAt),
        end_time: localTime(meetingEndAt)
      });
      setIsPersonDetected(null);
      setHasCheckedIn(false);
      emptyMinuteChecksRef.current = 0;
      cancellationRequestedForRef.current = null;
    } else {
      setPresentationMeetingStartAt(null);
      setPresentationMeetingEndAt(null);
      setPresentationDemoMeeting(null);
    }
    setExtendHours(0);
    setExtendMinutes(30);
  };

  const presentationNavigation = isPresentationMode && (
    <nav
      aria-label="Presentation modes"
      className={`fixed top-4 left-1/2 z-[100] w-[calc(100%-1rem)] max-w-max -translate-x-1/2 rounded-full border p-1.5 shadow-2xl backdrop-blur-xl ${presentationColors.bar}`}
    >
      <div className="flex max-w-full gap-1 overflow-x-auto">
        {presentationModes.map((mode, index) => (
          <button
            key={mode.key}
            type="button"
            aria-label={`Show ${mode.label}`}
            aria-current={presentationMode === mode.key ? 'step' : undefined}
            onClick={() => selectPresentationMode(mode.key)}
            className={`flex shrink-0 items-center gap-2 rounded-full px-3 py-2.5 text-xs font-semibold transition sm:px-4 sm:text-sm ${
              presentationMode === mode.key ? presentationColors.active : presentationColors.idle
            }`}
          >
            <span className="text-[10px] opacity-70">{index + 1}</span>
            {mode.label}
          </button>
        ))}
      </div>
    </nav>
  );
  const withPresentationNavigation = content => (
    <>
      {content}
      {presentationNavigation}
    </>
  );

  // --- RENDER ROUTER LAYER ---
  if (isAuthResolving || !isAuthenticated) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center text-slate-500 font-mono text-lg tracking-widest gap-4">
        <svg className="animate-spin h-8 w-8 text-white/50" viewBox="0 0 24 24" fill="none">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
        </svg>
        <span>CONNECTING TO OUTLOOK...</span>
      </div>
    );
  }

  if (!room) return <div className="min-h-screen bg-slate-950 flex items-center justify-center text-slate-500 font-mono text-lg tracking-widest">LOADING...</div>;

  // Camera Overlay Guide Frame Mode
  // Camera Overlay Mode
  if (isCameraMode) {
    return (
      <div className="relative w-screen h-screen bg-black flex items-center justify-center overflow-hidden">
        {/* CameraHost now handles both streaming and drawing dynamic boxes */}
        <CameraHost roomId={room.id} />
      </div>
    );
  }

  if (currentPage === 'schedule') {
    return withPresentationNavigation(
      <SchedulePage 
        roomEmail={room.email} 
        renderHeader={() => renderHeader('black')} 
        goHome={() => setCurrentPage('dashboard')} 
      />
    );
  }

  if (currentPage === 'booking') {
    return withPresentationNavigation(
      <BookingPage 
        roomId={room.id}
        renderHeader={() => renderHeader('black')} 
        goHome={() => setCurrentPage('dashboard')} 
        onSuccess={fetchBookings} 
      />
    );
  }

  if (currentPage === 'extend') {
    return withPresentationNavigation(
      <ExtendMeetingPage
        activeMeeting={activeMeeting}
        extendHours={extendHours}
        setExtendHours={setExtendHours}
        extendMinutes={extendMinutes}
        setExtendMinutes={setExtendMinutes}
        extendedEndDateTime={extendedEndDateTime}
        isExtending={isExtending}
        handleExtendMeeting={handleExtendMeeting}
        setCurrentPage={(page) => {
          if (isPresentationMode && page === 'dashboard' && presentationMode === 'EXTEND') {
            setPresentationMode('IN_USE');
          }
          setCurrentPage(page);
        }}
        renderHeader={renderHeader}
      />
    );
  }

  // Kiosk Dashboard Default Dynamic Wrapper Layout
  return (
    <>
    <div className={`h-screen w-screen max-h-screen bg-gradient-to-br ${currentStatus.bgStyle} text-slate-100 p-4 font-sans transition-all duration-1000 ease-in-out overflow-hidden select-none relative flex flex-col justify-between`}>  
      <div className={`absolute top-8 left-1/2 -translate-x-1/2 z-50 transition-all duration-500 ease-[cubic-bezier(0.175,0.885,0.32,1.275)] ${showToast ? 'translate-y-4 opacity-100' : '-translate-y-12 opacity-0 pointer-events-none'}`}>
        <div className="bg-black/70 backdrop-blur-xl border border-white/10 px-8 py-3.5 rounded-full shadow-[0_24px_50px_-12px_rgba(0,0,0,0.5)] flex items-center gap-4 w-max">
          <div className="bg-emerald-500 rounded-full p-1.5 text-black flex items-center justify-center shadow-inner">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={3.5} stroke="currentColor" className="size-5">
              <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
            </svg>
          </div>
          <span className="text-white text-lg font-semibold tracking-tight">
            {isPresentationMode && presentationNotice ? presentationNotice : 'Meeting Updated Successfully'}
          </span>
        </div>
      </div>

      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[700px] h-[700px] rounded-full filter blur-[160px] pointer-events-none opacity-60 mix-blend-screen transition-all duration-1000 ease-in-out animate-pulse" />

      <div className="z-10 grid grid-rows-[auto_1fr_auto] h-full w-full gap-6 md:gap-8">
        {renderHeader()}

        <div className={`flex flex-col items-center justify-center px-4 w-full max-w-7xl mx-auto text-center min-h-0 ${
          isPresentationMode && simulatedStatus === 'AVAILABLE' ? 'self-stretch' : 'self-center'
        }`}>
          <div className="w-full flex justify-center items-center shrink-0 max-w-full px-6">
            {renderStatusDisplay()}
          </div>
          
          {meetingToDisplay ? renderUpcomingMeetingCard() : renderEmptyMeetingCard()}
        </div>

        {/* --- BOTTOM CONTROLS FOOTER --- */}
        <div className="w-full pt-4 pb-2 shrink-0 overflow-visible relative">
          <div className="flex flex-row justify-between items-center w-full gap-6">
            
            {/* LEFT COMPONENT SLOT */}
            {currentStatus.text === "AVAILABLE" ? (
              <button 
                onClick={() => setCurrentPage('schedule')}
                className={scheduleButtonClass}
              >
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="size-7 text-slate-200 group-hover:text-white transition-colors">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5m-9-6h.008v.008H12v-.008ZM12 15h.008v.008H12V15Zm0 2.25h.008v.008H12v-.008ZM9.75 15h.008v.008H9.75V15Zm0 2.25h.008v.008H9.75v-.008ZM7.5 15h.008v.008H7.5V15Zm0 2.25h.008v.008H7.5v-.008Zm6.75-4.5h.008v.008h-.008v-.008Zm0 2.25h.008v.008h-.008V15Zm0 2.25h.008v.008h-.008v-.008Zm2.25-4.5h.008v.008H16.5v-.008Zm0 2.25h.008v.008H16.5V15Z" />
                </svg>
                <span className="text-lg md:text-2xl font-light text-white">Meeting's Schedule</span>
                
                {/* Badge now shows unconditionally, is completely static, and defaults to 0 */}
                <span className="absolute -top-2 -right-2 flex h-6 w-6 items-center justify-center rounded-full bg-red-500 text-xs font-bold text-white shadow-lg">
                  {futureMeetingsCount}
                </span>
              </button>
            ) : currentStatus.text === "BREAK" || currentStatus.text === "IN USE" ? (
              <button 
                onClick={handleEndMeetingEarly}
                className={scheduleButtonClass}
              >
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="size-7 text-white">
                  <path strokeLinecap="round" strokeLinejoin="round" d="m9.75 9.75 4.5 4.5m0-4.5-4.5 4.5M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
                </svg>
                <span className="text-lg md:text-2xl font-light text-white">End Meeting Early</span>
              </button>
            ) : (
              <div className="w-56 md:w-80 hidden md:block pointer-events-none" />
            )}

            {/* MIDDLE WARNING BANNER */}
            {showRoomWarning && (
              <div className="absolute left-1/2 -translate-x-1/2 flex flex-row items-center gap-3 text-amber-400 font-medium max-w-[45%] text-center justify-center pointer-events-none animate-fade-in px-4 z-10">
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className="size-6 shrink-0 animate-pulse">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 3.75h.008v.008H12v-.008Z" />
                </svg>
                <span className="text-sm md:text-xl font-bold tracking-tight whitespace-normal leading-tight">
                  {warningLabelText}
                </span>
              </div>
            )}

            {/* RIGHT COMPONENT SLOT */}
            {currentStatus.text === "BREAK" ? (
              <button 
                onClick={handleResumeMeeting}
                className={`${actionButtonClass} ml-auto`}
              >
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="size-7 text-slate-200 group-hover:text-white transition-colors">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5.25 5.653c0-.856.917-1.398 1.667-.986l11.54 6.347a1.125 1.125 0 0 1 0 1.972l-11.54 6.347c-.75.412-1.667-.13-1.667-.986V5.653Z" />
                </svg>
                <span className="text-lg md:text-2xl font-light text-white">Resume Meeting</span>
              </button>
            ) : showCheckInButton ? (
              <button 
                onClick={handleCheckIn}
                className={`${actionButtonClass} ml-auto`}
              >
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={3} stroke="currentColor" className="size-7 text-amber-400">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
                </svg>
                <span className="text-lg md:text-2xl font-black text-amber-300 uppercase">Check In</span>
              </button>
            ) : isLastFiveMinutes ? (
              <button 
                onClick={() => setCurrentPage('extend')}
                className={`${actionButtonClass} ml-auto`}
              >
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="size-7 text-slate-200 group-hover:text-white transition-colors">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                </svg>
                <span className="text-lg md:text-2xl font-light text-white">Extend Meeting</span>
              </button>
            ) : currentStatus.text !== "AVAILABLE" ? (
              <div className="w-56 md:w-80 h-16 md:h-20 ml-auto" />
            ) : (
              <button 
                onClick={() => setCurrentPage('booking')}
                className={`${actionButtonClass} ml-auto`}
              >
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="size-7 text-slate-200 group-hover:text-white transition-colors">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v6m3-3H9m12 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
                </svg>
                <span className="text-lg md:text-2xl font-light text-white">Quick Book</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {(!isPresentationMode || ['STARTING SOON', 'IN USE'].includes(currentStatus.text)) && (
        <OccupancySensor roomId={room.id} onOccupancyChange={handleOccupancyChange} />
      )}

      {/* FLOATING DEV SIMULATOR CONTROL PANEL (Only renders when simulation mode is active) */}
      {USE_SIMULATOR && (
        <div className="fixed bottom-4 left-4 z-[9999] bg-slate-900/95 text-white p-4 rounded-2xl shadow-2xl flex flex-col gap-2 border border-slate-700 backdrop-blur-md">
          <span className="text-[10px] font-bold tracking-widest text-slate-400 uppercase">Dev Simulator</span>
          <div className="flex gap-2">
            <button 
              onClick={() => setSimulatedStatus('STARTING_SOON')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${simulatedStatus === 'STARTING_SOON' ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 hover:bg-slate-700'}`}
            >
              ⏳ Starting Soon
            </button>
            <button 
              onClick={() => setSimulatedStatus('IN_USE')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${simulatedStatus === 'IN_USE' ? 'bg-red-500 text-white' : 'bg-slate-800 hover:bg-slate-700'}`}
            >
              🔴 In Use
            </button>
            <button 
              onClick={() => setSimulatedStatus('BREAK')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${simulatedStatus === 'BREAK' ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 hover:bg-slate-700'}`}
            >
              🟢 Break
            </button>
          </div>
          <div className="text-[10px] text-slate-400 mt-1">
            Active Meeting: <strong className="text-white">{activeMeeting ? activeMeeting.title : "None"}</strong>
          </div>
        </div>
      )}
    </div>
    {presentationNavigation}
    </>
  );
}

// --- OUTER WRAPPER ---
function AuthenticatedApp() {
  const [isMsalInitialized, setIsMsalInitialized] = useState(false);
  const isPresentationMode = new URLSearchParams(window.location.search).get('mode') === 'presentation';

  useEffect(() => {
    msalInstance.initialize()
      .then(() => {
        setIsMsalInitialized(true);
      })
      .catch((err) => {
        console.error("Critical failure initializing MSAL framework:", err);
      });
  }, []);

  if (!isMsalInitialized) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center text-slate-500 font-mono text-lg tracking-widest gap-4">
        <div className="animate-pulse">INITIALIZING AUTHENTICATION SYSTEM...</div>
      </div>
    );
  }

  return (
    <MsalProvider instance={msalInstance}>
      <AppContent isMsalInitialized={isMsalInitialized} isPresentationMode={isPresentationMode} />
    </MsalProvider>
  );
}

export default AuthenticatedApp;