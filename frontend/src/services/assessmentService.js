import api from './api';

export const assessmentService = {
  // Generate candidate questions (Algorithm 2)
  generateQuestions: async (payload) => {
    const res = await api.post('/assessments/generate', payload, {
      timeout: 180000,
    });
    return res.data;
  },

  // Retrieve questions for a generation request
  getGeneratedQuestions: async (requestId) => {
    const res = await api.get(`/assessments/${requestId}/questions`);
    return res.data;
  },

  // Get request metadata
  getGenRequest: async (requestId) => {
    const res = await api.get(`/assessments/${requestId}`);
    return res.data;
  },

  // List teacher's assessment generation requests
  listGenRequests: async () => {
    const res = await api.get('/assessments');
    return res.data;
  },

  // Edit draft question
  editQuestion: async (questionId, data) => {
    const res = await api.patch(`/assessments/questions/${questionId}`, data);
    return res.data;
  },

  // Delete draft question
  deleteQuestion: async (questionId) => {
    const res = await api.delete(`/assessments/questions/${questionId}`);
    return res.data;
  },

  // Regenerate a single question
  regenerateQuestion: async (questionId) => {
    const res = await api.post(`/assessments/questions/${questionId}/regenerate`, {}, {
      timeout: 90000,
    });
    return res.data;
  },

  // Regenerate an entire section (e.g. all MCQs)
  regenerateSection: async (requestId, questionType) => {
    const res = await api.post(`/assessments/${requestId}/regenerate-section`, { questionType }, {
      timeout: 120000,
    });
    return res.data;
  },

  // Save all as draft
  saveDraft: async (requestId) => {
    const res = await api.post(`/assessments/${requestId}/save-draft`);
    return res.data;
  },
};

export default assessmentService;

