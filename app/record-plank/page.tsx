'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useRouter } from 'next/navigation';
import Navbar from '@/components/Navbar';
import PlankTimer from '@/components/PlankTimer';
import { db } from '@/lib/firebase';
import { collection, query, where, getDocs, addDoc } from 'firebase/firestore';
import { getLocalDateString } from '@/lib/utils/dateUtils';

interface Challenge {
  id: string;
  title: string;
  startDate: string;
  endDate: string;
}

export default function RecordPlankPage() {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();

  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [selectedChallenge, setSelectedChallenge] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [alreadyRecorded, setAlreadyRecorded] = useState(false);
  const [showTimer, setShowTimer] = useState(false);
  const [showManualInput, setShowManualInput] = useState(false);
  const [manualMinutes, setManualMinutes] = useState('');
  const [manualSeconds, setManualSeconds] = useState('');
  const [completed, setCompleted] = useState(false);
  const [recordedDuration, setRecordedDuration] = useState(0);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!authLoading && !user) {
      router.push('/login');
    } else if (user) {
      fetchUserChallenges();
    }
  }, [user, authLoading, router]);

  async function fetchUserChallenges() {
    try {
      // Check if db is initialized
      if (!db || Object.keys(db).length === 0) {
        console.error('Firestore not initialized');
        setError('Database not initialized. Please refresh the page.');
        setLoading(false);
        return;
      }

      // Get challenges where user is a participant
      const participantsRef = collection(db, 'participants');
      const q = query(
        participantsRef,
        where('userId', '==', user?.uid)
      );
      const snapshot = await getDocs(q);

      // Filter by status to avoid compound index requirement
      const challengeIds = snapshot.docs
        .filter((doc) => doc.data().status === 'active')
        .map((doc) => doc.data().challengeId);

      if (challengeIds.length === 0) {
        setLoading(false);
        return;
      }

      // Fetch challenge details
      const challengesRef = collection(db, 'challenges');
      const challengePromises = challengeIds.map(async (id) => {
        const challengeQuery = query(challengesRef, where('__name__', '==', id));
        const challengeSnapshot = await getDocs(challengeQuery);
        if (!challengeSnapshot.empty) {
          return {
            id: challengeSnapshot.docs[0].id,
            ...challengeSnapshot.docs[0].data(),
          } as Challenge;
        }
        return null;
      });

      const challengeData = (await Promise.all(challengePromises)).filter(
        (c) => c !== null
      ) as Challenge[];

      // Filter for active challenges (today is between start and end date)
      const today = getLocalDateString();
      const activeChallenges = challengeData.filter(
        (c) => c.startDate <= today && c.endDate >= today
      );

      setChallenges(activeChallenges);
      if (activeChallenges.length === 1) {
        setSelectedChallenge(activeChallenges[0].id);
      }
    } catch (error) {
      console.error('Error fetching challenges:', error);
      setError('Failed to load challenges');
    } finally {
      setLoading(false);
    }
  }

  async function checkAlreadyRecorded(challengeId: string) {
    try {
      const today = getLocalDateString();
      console.log('Checking if already recorded for date:', today);
      console.log('User ID:', user?.uid);
      console.log('Challenge ID:', challengeId);

      const planksRef = collection(db, 'planks');
      const q = query(
        planksRef,
        where('userId', '==', user?.uid),
        where('challengeId', '==', challengeId),
        where('date', '==', today)
      );
      const snapshot = await getDocs(q);

      if (!snapshot.empty) {
        console.log('Found existing plank record:', snapshot.docs[0].data());
      } else {
        console.log('No existing plank found for today - you can record!');
      }

      return !snapshot.empty;
    } catch (error) {
      console.error('Error checking plank:', error);
      return false;
    }
  }

  async function handleStartTimer() {
    if (!selectedChallenge) {
      return setError('Please select a challenge');
    }

    // Check if already recorded today
    const recorded = await checkAlreadyRecorded(selectedChallenge);
    if (recorded) {
      setAlreadyRecorded(true);
      return;
    }

    setShowTimer(true);
  }

  async function handleShowManualInput() {
    if (!selectedChallenge) {
      return setError('Please select a challenge');
    }

    // Check if already recorded today
    const recorded = await checkAlreadyRecorded(selectedChallenge);
    if (recorded) {
      setAlreadyRecorded(true);
      return;
    }

    setShowManualInput(true);
  }

  async function handleManualSubmit() {
    const mins = parseInt(manualMinutes) || 0;
    const secs = parseInt(manualSeconds) || 0;
    const totalSeconds = mins * 60 + secs;

    if (totalSeconds < 10) {
      setError('Plank must be at least 10 seconds');
      return;
    }

    if (totalSeconds > 3600) {
      setError('Please enter a valid duration (max 60 minutes)');
      return;
    }

    await handleTimerComplete(totalSeconds);
  }

  async function handleTimerComplete(duration: number) {
    if (duration < 10) {
      setError('Plank must be at least 10 seconds');
      return;
    }

    try {
      setSaving(true);
      setError('');

      const today = getLocalDateString();

      await addDoc(collection(db, 'planks'), {
        userId: user?.uid,
        challengeId: selectedChallenge,
        date: today,
        duration: duration,
        notes: null,
        createdAt: new Date().toISOString(),
      });

      setRecordedDuration(duration);
      setCompleted(true);

      // Redirect to dashboard after 3 seconds
      setTimeout(() => {
        router.push('/dashboard');
      }, 3000);
    } catch (error: any) {
      console.error('Error saving plank:', error);
      setError(error.message || 'Failed to save plank');
    } finally {
      setSaving(false);
    }
  }

  if (authLoading || loading) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-blue-50 to-white flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto"></div>
          <p className="mt-4 text-gray-600">Loading...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return null;
  }

  if (completed) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-blue-50 to-white">
        <Navbar />
        <main className="container mx-auto px-4 py-12">
          <div className="max-w-2xl mx-auto text-center">
            <div className="bg-white rounded-lg shadow-lg p-12">
              <div className="text-6xl mb-6">🎉</div>
              <h1 className="text-4xl font-bold text-green-600 mb-4">Plank Recorded!</h1>
              <p className="text-2xl text-gray-700 mb-2">
                Duration: <span className="font-bold">{Math.floor(recordedDuration / 60)}:{(recordedDuration % 60).toString().padStart(2, '0')}</span>
              </p>
              <p className="text-gray-600 mb-8">Great job! Keep up the streak! 💪</p>
              <p className="text-sm text-gray-500">Redirecting to dashboard...</p>
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (alreadyRecorded) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-blue-50 to-white">
        <Navbar />
        <main className="container mx-auto px-4 py-12">
          <div className="max-w-2xl mx-auto text-center">
            <div className="bg-white rounded-lg shadow-lg p-12">
              <div className="text-6xl mb-6">✅</div>
              <h1 className="text-3xl font-bold text-gray-900 mb-4">Already Recorded Today</h1>
              <p className="text-gray-600 mb-8">
                You've already recorded your plank for today. Come back tomorrow!
              </p>
              <button
                onClick={() => router.push('/dashboard')}
                className="bg-blue-600 hover:bg-blue-700 text-white px-8 py-3 rounded-lg font-semibold transition"
              >
                Go to Dashboard
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (challenges.length === 0) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-blue-50 to-white">
        <Navbar />
        <main className="container mx-auto px-4 py-12">
          <div className="max-w-2xl mx-auto text-center">
            <div className="bg-white rounded-lg shadow-lg p-12">
              <div className="text-6xl mb-6">📋</div>
              <h1 className="text-3xl font-bold text-gray-900 mb-4">No Active Challenges</h1>
              <p className="text-gray-600 mb-8">
                You're not currently participating in any active challenges.
              </p>
              <button
                onClick={() => router.push('/dashboard')}
                className="bg-blue-600 hover:bg-blue-700 text-white px-8 py-3 rounded-lg font-semibold transition"
              >
                Go to Dashboard
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-blue-50 to-white">
      <Navbar />

      <main className="container mx-auto px-4 py-6 md:py-12">
        <div className="max-w-4xl mx-auto">
          <h1 className="text-2xl md:text-4xl font-bold text-gray-900 text-center mb-6 md:mb-8">
            Record Your Daily Plank
          </h1>

          {error && (
            <div className="mb-6 p-3 md:p-4 bg-red-50 border border-red-200 text-red-700 text-sm md:text-base rounded-lg text-center">
              {error}
            </div>
          )}

          <div className="bg-white rounded-lg shadow-lg p-6 md:p-8">
            {!showTimer && !showManualInput ? (
              <div className="text-center">
                {challenges.length > 1 && (
                  <div className="mb-8">
                    <label className="block text-lg font-medium text-gray-700 mb-3">
                      Select Challenge
                    </label>
                    <select
                      value={selectedChallenge}
                      onChange={(e) => setSelectedChallenge(e.target.value)}
                      className="w-full max-w-md mx-auto px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent text-lg"
                    >
                      <option value="">-- Select a challenge --</option>
                      {challenges.map((challenge) => (
                        <option key={challenge.id} value={challenge.id}>
                          {challenge.title}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="mb-8">
                  <div className="text-6xl mb-4">⏱️</div>
                  <p className="text-gray-600 mb-6">
                    How would you like to record your plank?
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row gap-4 justify-center items-center">
                  <button
                    onClick={handleStartTimer}
                    disabled={!selectedChallenge}
                    className="bg-blue-600 hover:bg-blue-700 text-white px-8 py-4 rounded-lg font-semibold text-lg transition disabled:opacity-50 disabled:cursor-not-allowed w-full sm:w-auto"
                  >
                    Use In-App Timer
                  </button>
                  <span className="text-gray-400">or</span>
                  <button
                    onClick={handleShowManualInput}
                    disabled={!selectedChallenge}
                    className="bg-gray-100 hover:bg-gray-200 text-gray-700 px-8 py-4 rounded-lg font-semibold text-lg transition disabled:opacity-50 disabled:cursor-not-allowed border border-gray-300 w-full sm:w-auto"
                  >
                    Enter Time Manually
                  </button>
                </div>

                <p className="text-sm text-gray-500 mt-6">
                  Use manual entry if you timed your plank with an external timer.
                </p>
              </div>
            ) : showManualInput ? (
              <div className="text-center py-8">
                {saving ? (
                  <div>
                    <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto mb-4"></div>
                    <p className="text-gray-600">Saving your plank...</p>
                  </div>
                ) : (
                  <>
                    <h2 className="text-2xl font-bold text-gray-900 mb-6">Enter Your Plank Time</h2>
                    <div className="flex items-center justify-center gap-4 mb-8">
                      <div>
                        <input
                          type="number"
                          min="0"
                          max="60"
                          placeholder="0"
                          value={manualMinutes}
                          onChange={(e) => setManualMinutes(e.target.value)}
                          className="w-20 text-center text-4xl font-bold border-2 border-gray-300 rounded-lg py-3 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                        />
                        <p className="text-sm text-gray-500 mt-1">minutes</p>
                      </div>
                      <span className="text-4xl font-bold text-gray-400">:</span>
                      <div>
                        <input
                          type="number"
                          min="0"
                          max="59"
                          placeholder="0"
                          value={manualSeconds}
                          onChange={(e) => setManualSeconds(e.target.value)}
                          className="w-20 text-center text-4xl font-bold border-2 border-gray-300 rounded-lg py-3 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                        />
                        <p className="text-sm text-gray-500 mt-1">seconds</p>
                      </div>
                    </div>
                    <p className="text-sm text-gray-500 mb-6">Minimum 10 seconds required</p>
                    <div className="flex flex-col sm:flex-row gap-4 justify-center">
                      <button
                        onClick={() => {
                          setShowManualInput(false);
                          setManualMinutes('');
                          setManualSeconds('');
                          setError('');
                        }}
                        className="bg-gray-200 hover:bg-gray-300 text-gray-700 px-8 py-3 rounded-lg font-semibold transition"
                      >
                        Back
                      </button>
                      <button
                        onClick={handleManualSubmit}
                        className="bg-green-600 hover:bg-green-700 text-white px-8 py-3 rounded-lg font-semibold transition"
                      >
                        Save Plank
                      </button>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div className="py-12">
                {saving ? (
                  <div className="text-center">
                    <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto mb-4"></div>
                    <p className="text-gray-600">Saving your plank...</p>
                  </div>
                ) : (
                  <PlankTimer onComplete={handleTimerComplete} />
                )}
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
