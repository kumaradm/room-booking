// OccupancySensor.jsx
import { useEffect, useRef } from 'react';
import { supabase } from '../supabaseClient';

export default function OccupancySensor({ roomId, onOccupancyChange }) {
  const onOccupancyChangeRef = useRef(onOccupancyChange);

  useEffect(() => {
    onOccupancyChangeRef.current = onOccupancyChange;
  }, [onOccupancyChange]);

  useEffect(() => {
    if (!roomId) return;

    let pollTimer;
    let isMounted = true;

    async function syncOccupancyStatus() {
      const { data, error } = await supabase
        .from('rooms')
        .select('is_occupied')
        .eq('id', roomId)
        .single();

      if (error) {
        console.error("Failed to fetch room occupancy:", error);
      } else if (isMounted && data && onOccupancyChangeRef.current) {
        onOccupancyChangeRef.current(!!data.is_occupied);
      }
    }

    syncOccupancyStatus();
    pollTimer = setInterval(syncOccupancyStatus, 1000);

    const channel = supabase
      .channel('room-occupancy-sync')
      .on(
        'broadcast',
        { event: 'occupancy_change' },
        (payload) => {
          if (payload.payload?.roomId === roomId && onOccupancyChangeRef.current) {
            onOccupancyChangeRef.current(!!payload.payload.isPersonDetected);
          }
        }
      )
      .subscribe();

    return () => {
      isMounted = false;
      clearInterval(pollTimer);
      supabase.removeChannel(channel);
    };
  }, [roomId]);

  // Return null so nothing renders on screen
  return null;
}