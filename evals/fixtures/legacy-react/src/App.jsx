import { Routes, Route } from 'react-router-dom';
import SignIn from './pages/SignIn';
import Checkout from './pages/Checkout';
import Help from './pages/Help';
export default function App() {
  return (
    <Routes>
      <Route path="/sign-in" element={<SignIn />} />
      <Route path="/checkout" element={<Checkout />} />
      <Route path="/help" element={<Help />} />
    </Routes>
  );
}
