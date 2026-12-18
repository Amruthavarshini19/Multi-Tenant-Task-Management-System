import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import axios from 'axios';
import { useAuth } from './AuthContext';

const ProjectsContext = createContext({ projects: [], reload: () => {} });

/** The current workspace's projects, shared by the sidebar and pages. */
export const ProjectsProvider = ({ children }) => {
  const { user } = useAuth();
  const [projects, setProjects] = useState([]);
  const [loaded, setLoaded] = useState(false);

  const reload = useCallback(async () => {
    if (!user) { setProjects([]); return []; }
    try {
      const { data } = await axios.get('/api/projects');
      setProjects(data);
      return data;
    } catch {
      return [];
    } finally {
      setLoaded(true);
    }
  }, [user]);

  useEffect(() => { setLoaded(false); reload(); }, [user?.orgId, reload]); // eslint-disable-line react-hooks/exhaustive-deps

  return <ProjectsContext.Provider value={{ projects, loaded, reload }}>{children}</ProjectsContext.Provider>;
};

export const useProjects = () => useContext(ProjectsContext);
