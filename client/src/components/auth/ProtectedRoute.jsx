import { useSelector } from 'react-redux';
import { Navigate, useLocation } from 'react-router-dom';
import Loader from '../common/Loader.jsx';

const ProtectedRoute = ({ children }) => {
  const { user, sessionStatus } = useSelector((state) => state.session);
  const location = useLocation();

  if (sessionStatus === 'booting') {
    return <Loader fullPage text="Restoring session..." />;
  }

  if (sessionStatus !== 'authenticated' || !user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return children;
};

export default ProtectedRoute;
