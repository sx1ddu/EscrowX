import { useEffect } from 'react';
import { useDispatch } from 'react-redux';
import { refreshSession } from '../../store/slices/session.slice.js';

export default function AuthBootstrap({ children }) {
  const dispatch = useDispatch();

  useEffect(() => {
    dispatch(refreshSession());
  }, [dispatch]);

  return children;
}
