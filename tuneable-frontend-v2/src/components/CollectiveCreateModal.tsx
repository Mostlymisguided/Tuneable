import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from '../utils/toast';
import { prepareProfileImage } from '../utils/profileImage';
import { X, Loader2, Image } from 'lucide-react';
import { collectiveAPI } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import LocationAutocomplete from './LocationAutocomplete';
import type { ResolvedLocation } from '../utils/locationHelpers';
import {
  COLLECTIVE_TYPE_OPTIONS,
  isVenueCollective,
  type CollectiveType,
} from '../utils/collectiveTypes';

interface CollectiveCreateModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (collective: any) => void;
  initialType?: CollectiveType[];
}

const CollectiveCreateModal: React.FC<CollectiveCreateModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  initialType = ['collective'],
}) => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [isLoading, setIsLoading] = useState(false);
  const [profilePicture, setProfilePicture] = useState<File | null>(null);
  const [profilePicturePreview, setProfilePicturePreview] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [genresInput, setGenresInput] = useState('');
  const [location, setLocation] = useState<ResolvedLocation | null>(null);
  const [formData, setFormData] = useState({
    name: '',
    description: '',
    email: '',
    website: '',
    type: initialType,
    genres: [] as string[],
    foundedAt: '',
    foundedYear: ''
  });

  // Reset form when modal opens/closes
  useEffect(() => {
    if (isOpen) {
      setFormData({
        name: '',
        description: '',
        email: user?.email || '',
        website: '',
        type: initialType,
        genres: [],
        foundedAt: '',
        foundedYear: ''
      });
      setGenresInput('');
      setProfilePicture(null);
      setProfilePicturePreview(null);
      setLocation(null);
    }
  }, [isOpen, user, initialType]);

  // Process genres from input string
  const handleGenresInputBlur = () => {
    const genres = genresInput.split(',').map(g => g.trim()).filter(g => g.length > 0);
    setFormData(prev => ({ ...prev, genres }));
  };

  const handleGenresInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleGenresInputBlur();
    }
  };

  // Handle profile picture selection
  const handleProfilePictureChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const prepared = await prepareProfileImage(file);
      setProfilePicture(prepared);

      const reader = new FileReader();
      reader.onloadend = () => {
        setProfilePicturePreview(reader.result as string);
      };
      reader.readAsDataURL(prepared);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not use that image');
      setProfilePicture(null);
      setProfilePicturePreview(null);
    } finally {
      if (e.target) e.target.value = '';
    }
  };

  const handleCreateCollective = async () => {
    if (!formData.name || !formData.email) {
      toast.error('Name and email are required');
      return;
    }
    if (formData.type.length === 0) {
      toast.error('Please select at least one type');
      return;
    }
    if (isVenueCollective(formData.type) && !location?.placeId) {
      toast.error('Venues must be bound to a Mapbox place');
      return;
    }

    try {
      setIsLoading(true);
      
      // Process genres from input if not already processed (in case user didn't blur or press Enter)
      let genresToUse = formData.genres;
      if (genresInput.trim()) {
        const processedGenres = genresInput.split(',').map(g => g.trim()).filter(g => g.length > 0);
        if (processedGenres.length > 0) {
          genresToUse = processedGenres;
        }
      }
      
      // Create FormData for file upload
      const createData = new FormData();
      createData.append('name', formData.name);
      createData.append('email', formData.email);
      if (formData.description) createData.append('description', formData.description);
      if (formData.website) createData.append('website', formData.website);
      // Send types as multiple 'type' fields (FormData standard for arrays)
      formData.type.forEach((t: CollectiveType) => createData.append('type', t));
      if (location) {
        createData.append('location', JSON.stringify(location));
      }
      if (genresToUse.length > 0) {
        genresToUse.forEach(genre => createData.append('genres', genre));
      }
      if (formData.foundedAt) createData.append('foundedAt', formData.foundedAt);
      if (formData.foundedYear) createData.append('foundedYear', formData.foundedYear);
      if (profilePicture) createData.append('profilePicture', profilePicture);
      
      const response = await collectiveAPI.createCollective(createData);
      
      toast.success('Collective created successfully!');
      
      // Call onSuccess callback if provided
      if (onSuccess) {
        onSuccess(response.collective);
      } else {
        // Default behavior: navigate to collective profile
        if (response.collective?.slug) {
          navigate(`/collective/${response.collective.slug}`);
        }
      }
      
      // Close modal
      onClose();
    } catch (error: any) {
      console.error('Error creating collective:', error);
      const data = error.response?.data;
      const message = data?.error
        ? (data.details ? `${data.error}: ${data.details}` : data.error)
        : 'Failed to create collective';
      toast.error(message);
    } finally {
      setIsLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-[10000] p-4">
      <div className="bg-gray-800 rounded-lg p-6 max-w-md w-full max-h-[90vh] overflow-y-auto">
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-2xl font-bold text-white">
            Create Collective
          </h2>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-white transition-colors"
          >
            <X className="h-6 w-6" />
          </button>
        </div>
        
        <div className="space-y-4">
          <div>
            <label className="block text-white font-medium mb-2">
              Name *
            </label>
            <input
              type="text"
              value={formData.name}
              onChange={(e) => setFormData(prev => ({ ...prev, name: e.target.value }))}
              className="w-full px-4 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white focus:outline-none focus:border-purple-500"
              placeholder="Enter name"
            />
          </div>
          
          <div>
            <label className="block text-white font-medium mb-2">
              Type{formData.type.length > 1 ? 's' : ''} (select one or more)
            </label>
            <div className="flex flex-wrap gap-2">
              {COLLECTIVE_TYPE_OPTIONS.map((option) => {
                const isSelected = formData.type.includes(option.value);
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => {
                      setFormData(prev => ({
                        ...prev,
                        type: isSelected
                          ? prev.type.filter((t: CollectiveType) => t !== option.value)
                          : [...prev.type, option.value]
                      }));
                    }}
                    className={`px-4 py-2 rounded-full text-sm font-medium border transition-colors ${
                      isSelected
                        ? 'bg-purple-600 text-white border-purple-500'
                        : 'bg-gray-700 text-gray-300 border-gray-600 hover:bg-gray-600 hover:border-gray-500'
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
            {formData.type.length === 0 && (
              <p className="text-xs text-red-400 mt-2">Please select at least one type</p>
            )}
          </div>

          <div>
            <LocationAutocomplete
              label={isVenueCollective(formData.type) ? 'Place *' : 'Location'}
              description={
                isVenueCollective(formData.type)
                  ? 'Venues must be bound to a specific Mapbox place. Search for the venue address or neighbourhood.'
                  : 'Optional city or region for this collective.'
              }
              value={location}
              onChange={setLocation}
              searchMode={isVenueCollective(formData.type) ? 'venue' : 'place'}
              placeholder={
                isVenueCollective(formData.type)
                  ? 'Search venue, address, or neighbourhood…'
                  : 'Search city, town, or region…'
              }
            />
          </div>
          
          <div>
            <label className="block text-white font-medium mb-2">Email *</label>
            <input
              type="email"
              value={formData.email}
              onChange={(e) => setFormData(prev => ({ ...prev, email: e.target.value }))}
              className="w-full px-4 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white focus:outline-none focus:border-purple-500"
              placeholder="collective@example.com"
            />
          </div>
          
          <div>
            <label className="block text-white font-medium mb-2">Description</label>
            <textarea
              value={formData.description}
              onChange={(e) => setFormData(prev => ({ ...prev, description: e.target.value }))}
              className="w-full px-4 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white focus:outline-none focus:border-purple-500"
              rows={3}
              placeholder="Tell us about your collective..."
            />
          </div>
          
          <div>
            <label className="block text-white font-medium mb-2">Website</label>
            <input
              type="url"
              value={formData.website}
              onChange={(e) => setFormData(prev => ({ ...prev, website: e.target.value }))}
              className="w-full px-4 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white focus:outline-none focus:border-purple-500"
              placeholder="https://example.com"
            />
          </div>
          
          <div>
            <label className="block text-white font-medium mb-2">Founded</label>
            <input
              type="date"
              value={formData.foundedAt}
              onChange={(e) => setFormData(prev => ({ ...prev, foundedAt: e.target.value }))}
              className="w-full px-4 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white focus:outline-none focus:border-purple-500"
            />
            <p className="text-xs text-gray-400 mt-1">
              Founder tips count from this day. Leave it blank if the place was founded before Tuneable — every founder tip counts.
            </p>
          </div>

          <div>
            <label className="block text-white font-medium mb-2">Founded Year</label>
            <input
              type="number"
              value={formData.foundedYear}
              onChange={(e) => setFormData(prev => ({ ...prev, foundedYear: e.target.value }))}
              className="w-full px-4 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white focus:outline-none focus:border-purple-500"
              placeholder="2020"
              min="1900"
              max={new Date().getFullYear()}
            />
          </div>

          <div>
            <label className="block text-white font-medium mb-2">Genres (comma-separated)</label>
            <input
              type="text"
              value={genresInput}
              onChange={(e) => setGenresInput(e.target.value)}
              onBlur={handleGenresInputBlur}
              onKeyDown={handleGenresInputKeyDown}
              className="w-full px-4 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white focus:outline-none focus:border-purple-500"
              placeholder="electronic, hip-hop, rock"
            />
            <p className="text-xs text-gray-400 mt-1">
              Press Enter or click outside to save genres
            </p>
          </div>

          <div>
            <label className="block text-white font-medium mb-2">Profile Picture</label>
            <div className="flex items-center space-x-4">
              {profilePicturePreview ? (
                <img
                  src={profilePicturePreview}
                  alt="Profile preview"
                  className="w-20 h-20 rounded-lg object-cover border border-gray-600"
                />
              ) : (
                <div className="w-20 h-20 rounded-lg bg-gray-700 border border-gray-600 flex items-center justify-center">
                  <Image className="w-8 h-8 text-gray-400" />
                </div>
              )}
              <div className="flex-1">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-4 py-2 bg-gray-700 hover:bg-gray-600 border border-gray-600 rounded-lg text-white text-sm transition-colors"
                >
                  {profilePicture ? 'Change Picture' : 'Upload Picture'}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,.heic,.heif"
                  onChange={handleProfilePictureChange}
                  className="hidden"
                />
                {profilePicture && (
                  <p className="text-xs text-gray-400 mt-1">{profilePicture.name}</p>
                )}
              </div>
            </div>
          </div>
        </div>
        
        <div className="flex space-x-3 mt-6">
          <button
            onClick={handleCreateCollective}
            disabled={isLoading || !formData.name || !formData.email || formData.type.length === 0 || (isVenueCollective(formData.type) && !location?.placeId)}
            className="flex-1 px-4 py-2 bg-purple-600 hover:bg-purple-700 disabled:bg-gray-600 disabled:cursor-not-allowed text-white rounded-lg font-medium transition-colors"
          >
            {isLoading ? (
              <span className="flex items-center justify-center space-x-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Creating...</span>
              </span>
            ) : (
              'Create Collective'
            )}
          </button>
          <button
            onClick={onClose}
            className="px-4 py-2 bg-gray-600 hover:bg-gray-700 text-white rounded-lg font-medium transition-colors"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};

export default CollectiveCreateModal;

