// OccupancySensor.jsx
import React, { useEffect } from 'react';
import { supabase } from '../supabaseClient';

export default function OccupancySensor({ roomId, onOccupancyChange }) {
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
      } else if (isMounted && data && onOccupancyChange) {
        onOccupancyChange(!!data.is_occupied);
      }
    }

    const channel = supabase
      .channel('room-occupancy-sync')
      .on(
        'broadcast',
        { event: 'occupancy_change' },
        (payload) => {
          if (payload.payload.roomId === roomId && onOccupancyChange) {
            onOccupancyChange(payload.payload.isPersonDetected);
          }
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          syncOccupancyStatus();
          if (!pollTimer) {
            pollTimer = setInterval(syncOccupancyStatus, 60000);
          }
        }
      });

    return () => {
      isMounted = false;
      clearInterval(pollTimer);
      supabase.removeChannel(channel);
    };
  }, [roomId, onOccupancyChange]);

  // Return null so nothing renders on screen
  return null;
}