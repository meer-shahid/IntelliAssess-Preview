import api from './api';

export const syllabusService = {
  // Syllabi CRUD
  createSyllabus: async (data) => {
    const res = await api.post('/syllabus', data);
    return res.data;
  },

  listSyllabi: async () => {
    const res = await api.get('/syllabus');
    return res.data;
  },

  getSyllabus: async (id) => {
    const res = await api.get(`/syllabus/${id}`);
    return res.data;
  },

  updateSyllabus: async (id, data) => {
    const res = await api.patch(`/syllabus/${id}`, data);
    return res.data;
  },

  deleteSyllabus: async (id) => {
    const res = await api.delete(`/syllabus/${id}`);
    return res.data;
  },

  // Units CRUD
  createUnit: async (syllabusId, unitData) => {
    const res = await api.post(`/syllabus/${syllabusId}/units`, unitData);
    return res.data;
  },

  updateUnit: async (syllabusId, unitId, unitData) => {
    const res = await api.put(`/syllabus/${syllabusId}/units/${unitId}`, unitData);
    return res.data;
  },

  deleteUnit: async (syllabusId, unitId) => {
    const res = await api.delete(`/syllabus/${syllabusId}/units/${unitId}`);
    return res.data;
  },

  // Topics CRUD
  createTopic: async (syllabusId, unitId, topicData) => {
    const res = await api.post(`/syllabus/${syllabusId}/units/${unitId}/topics`, topicData);
    return res.data;
  },

  updateTopic: async (syllabusId, unitId, topicId, topicData) => {
    const res = await api.put(`/syllabus/${syllabusId}/units/${unitId}/topics/${topicId}`, topicData);
    return res.data;
  },

  deleteTopic: async (syllabusId, unitId, topicId) => {
    const res = await api.delete(`/syllabus/${syllabusId}/units/${unitId}/topics/${topicId}`);
    return res.data;
  },

  // File Upload & Extraction (Algorithm 1)
  uploadSyllabusFile: async (syllabusId, file, onUploadProgress) => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('syllabusId', syllabusId);

    const res = await api.post('/upload/syllabus', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
      timeout: 180000,
      onUploadProgress: (progressEvent) => {
        if (onUploadProgress && progressEvent.total) {
          const percent = Math.round((progressEvent.loaded * 100) / progressEvent.total);
          onUploadProgress(percent);
        }
      },
    });
    return res.data;
  },

  getExtractionStatus: async (jobId) => {
    const res = await api.get(`/upload/status/${jobId}`);
    return res.data;
  },
};

export default syllabusService;

