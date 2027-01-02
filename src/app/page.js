"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { mountBubbles } from "./softSplit";
import styles from "./page.module.css";
import { getLocationsWithPeople, getPeopleWithLocations } from "@/lib/api";
import LocationFilter from "./LocationFilter";
import SearchBar from "./SearchBar";
import PersonDetailsCard from "./PersonDetailsCard";
import AddPersonButton from "./AddPersonButton";
import AddPersonCard from "./AddPersonCard";
import Notification from "./Notification";
import AccountMenu from "./AccountMenu";
import ApiKeysCard from "./ApiKeysCard";
import ZoomControls from "./ZoomControls";
import { supabase } from '@/lib/supabase';
import { addPerson } from '@/lib/api';
import { updatePerson } from '@/lib/api';
import { deletePerson } from '@/lib/api';

export default function Home() {
  const router = useRouter();
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const bubblesRef = useRef(null);
  const mapInitializedRef = useRef(false); // Track if map has been initialized
  const [currentOnly, setCurrentOnly] = useState(false);
  const [selectedPerson, setSelectedPerson] = useState(null);
  const [isAddPersonOpen, setIsAddPersonOpen] = useState(false);
  const [isApiKeysOpen, setIsApiKeysOpen] = useState(false);
  const [notification, setNotification] = useState(null); // {message, type}
  const [email, setEmail] = useState("");
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [people, setPeople] = useState([])
  const [isLoading, setIsLoading] = useState(true);
  const [locationsWithPeople, setLocationsWithPeople] = useState([])

  // Supabase sends the initial session and subsequent sign-in changes.
  useEffect(() => {
    let accountId;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_, session) => {
      if (!session) {
        setIsAuthenticated(false);
        router.replace("/login");
        return;
      }
      if (accountId && accountId !== session.user.id) {
        // Never display the previous account's pins under a new email.
        window.location.reload();
        return;
      }
      accountId = session.user.id;
      setEmail(session.user.email || "");
      setIsAuthenticated(true);
      setIsLoading(false);
    });
    return () => subscription.unsubscribe();
  }, [router]);

  // Load people data
  useEffect(() => {
    async function loadData() {
      if (!isAuthenticated) return

      try {
        const data = await getPeopleWithLocations()
        setPeople(data)
      } catch (error) {
        console.error('Failed to load data:', error)
      }
    }

    loadData()
  }, [isAuthenticated])

  useEffect(() => {
    async function loadLocations() {
      if (!isAuthenticated) return

      try {
        const data = await getLocationsWithPeople()
        setLocationsWithPeople(data)
      } catch (error) {
        console.error('Failed to load locations:', error)
      }
    }

    loadLocations()
  }, [isAuthenticated, people]) // Reload when people change

  // Map initialization - always called, but only runs if authenticated
  useEffect(() => {
    if (!isAuthenticated || !mapContainerRef.current || mapInitializedRef.current) return;

    mapInitializedRef.current = true; // Mark as initialized

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: "https://tiles.openfreemap.org/styles/bright",
      center: [0, 20],
      zoom: 2,
      attributionControl: false, // Remove attribution control
      dragRotate: false, // Disable map rotation
    });

    mapRef.current = map;

    // Customize map style once loaded
    map.on("style.load", () => {
      // Hide most labels except for country and state names
      const layers = map.getStyle().layers;
      layers.forEach((layer) => {
        if (layer.type === "symbol") {
          // Keep country and state/province labels visible
          if (
            layer.id.includes("place") ||
            layer.id.includes("country") ||
            layer.id.includes("state")
          ) {
          } else {
            // Hide everything else (roads, POIs, etc.)
            map.setLayoutProperty(layer.id, "visibility", "none");
          }
        }
      });
    });



    // Clear selection when clicking on the map
    map.on("click", () => {
      setSelectedPerson(null);
    });

    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapInitializedRef.current = false;
      }
    };
  }, [isAuthenticated]); // Only depend on auth status

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const visible = locationsWithPeople.filter(loc => !currentOnly || loc.is_current);
    const bubbles = mountBubbles(map, visible, {
      select(personId) {
        setSelectedPerson(people.find(person => person.id === personId));
      },
      expand(center, zoom) {
        setSelectedPerson(null);
        map.flyTo({ center, zoom, duration: 1200 });
      },
    });
    bubblesRef.current = bubbles;
    return () => {
      bubbles.remove();
      bubblesRef.current = null;
    };
  }, [isAuthenticated, locationsWithPeople, people, currentOnly]);

  useEffect(() => {
    bubblesRef.current?.highlight(selectedPerson?.id);
  }, [isAuthenticated, locationsWithPeople, people, currentOnly, selectedPerson]);

  // Searching frames the contact. A marker click preserves the current camera.
  function selectFromSearch(person) {
    setSelectedPerson(person);
    if (!person?.locations.length || !mapRef.current) return;
    const personLocations = person.locations.filter(loc => !currentOnly || loc.is_current);
    if (!personLocations.length) return;

    // If person has only one location, fly to it
    if (personLocations.length === 1) {
      const location = personLocations[0];
      mapRef.current.flyTo({
        center: [location.longitude, location.latitude],
        zoom: 12,
        duration: 2000,
      });
    } else {
      // If person has multiple locations, fit bounds to show all
      const bounds = new maplibregl.LngLatBounds();
      personLocations.forEach((loc) => {
        bounds.extend([loc.longitude, loc.latitude]);
      });

      mapRef.current.fitBounds(bounds, {
        padding: 100,
        duration: 2000,
      });
    }
  }

  // Don't render map until authenticated (after all hooks are called)
  if (isLoading || !isAuthenticated) {
    return null;
  }

  return (
    <div className={styles.container}>
      <div ref={mapContainerRef} className={styles.mapContainer} />
      <div className={styles.searchBarOverlay} hidden={isAddPersonOpen || isApiKeysOpen}>
        <SearchBar
          people={people}
          selectedPerson={selectedPerson}
          onSelectPerson={selectFromSearch}
        />
        <LocationFilter
          active={currentOnly}
          onChange={setCurrentOnly}
          empty={!selectedPerson && people.length > 0 && !locationsWithPeople.some(loc => loc.is_current)}
        />
        <PersonDetailsCard
          person={selectedPerson}
          onClose={() => setSelectedPerson(null)}
          onNotification={setNotification}
          onSave={async (updatedPerson) => {
            try {
              const result = await updatePerson(updatedPerson.id, {
                firstName: updatedPerson.first_name,
                lastName: updatedPerson.last_name,
                bio: updatedPerson.bio,
                locations: updatedPerson.locations,
                profilePicture: updatedPerson.profilePictureFile // Pass the file for upload
              })

              // Update the details card immediately
              setSelectedPerson(result);

              // Refresh data
              const updatedPeople = await getPeopleWithLocations()
              setPeople(updatedPeople)

              const updatedLocations = await getLocationsWithPeople()
              setLocationsWithPeople(updatedLocations)

              setNotification({
                message: `${updatedPerson.first_name} ${updatedPerson.last_name} updated successfully!`,
                type: "success"
              })
            } catch (error) {
              console.error('Error updating person:', error)
              setNotification({
                message: "Failed to update person.",
                type: "error"
              })
            }
          }}
          onDelete={async (personToDelete) => {
            try {
              await deletePerson(personToDelete.id);

              // Refresh data
              const updatedPeople = await getPeopleWithLocations();
              setPeople(updatedPeople);

              const updatedLocations = await getLocationsWithPeople();
              setLocationsWithPeople(updatedLocations);

              // Clear selection
              setSelectedPerson(null);

              setNotification({
                message: `${personToDelete.first_name} ${personToDelete.last_name} deleted successfully.`,
                type: "success"
              });
            } catch (error) {
              console.error('Error deleting person:', error);
              setNotification({
                message: "Failed to delete person.",
                type: "error"
              });
            }
          }}
        />
      </div>
      {isAddPersonOpen ? (
        <AddPersonCard
          onClose={() => setIsAddPersonOpen(false)}
          onNotification={setNotification}
          onAdd={async (data) => {
            try {
              const newPerson = await addPerson(data)

              // Refresh data
              const updatedPeople = await getPeopleWithLocations()
              setPeople(updatedPeople)

              const updatedLocations = await getLocationsWithPeople()
              setLocationsWithPeople(updatedLocations)

              setNotification({
                message: `${data.firstName} ${data.lastName} added successfully!`,
                type: "success"
              })
              setIsAddPersonOpen(false)
            } catch (error) {
              console.error('Error adding person:', error)
              setNotification({
                message: "Failed to add person. Please try again.",
                type: "error"
              })
            }
          }}
        />
      ) : (
        <>
          <AddPersonButton onClick={() => {
            setSelectedPerson(null);
            setIsApiKeysOpen(false);
            setIsAddPersonOpen(true);
          }} />
          <ZoomControls
            onZoomIn={() => mapRef.current?.zoomIn()}
            onZoomOut={() => mapRef.current?.zoomOut()}
          />
          <AccountMenu
            email={email}
            onApiKeys={() => {
              setSelectedPerson(null);
              setIsApiKeysOpen(true);
            }}
            onLogout={async () => {
              const { error } = await supabase.auth.signOut();
              if (error) setNotification({ type: "error", message: "Could not log out. Please try again." });
            }}
          />
          {isApiKeysOpen && (
            <ApiKeysCard
              onClose={() => setIsApiKeysOpen(false)}
              onNotification={setNotification}
            />
          )}
        </>
      )}

      {/* Notification */}
      {notification && (
        <Notification
          message={notification.message}
          type={notification.type}
          onClose={() => setNotification(null)}
        />
      )}
    </div>
  );
}
