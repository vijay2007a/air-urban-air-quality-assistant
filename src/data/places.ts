import type { LngLat } from '../lib/geo';

/** Real geographic city centres. State names match the boundary file (india-states.geojson). */
export type City = { id: string; name: string; state: string; at: LngLat };
export type Neighborhood = { id: string; name: string; city: string; at: LngLat; note?: string };

const c = (name: string, state: string, lat: number, lon: number): City => ({
  id: name.toLowerCase().replace(/[^a-z]+/g, '-'), name, state, at: [lon, lat],
});

export const CITIES: City[] = [
  c('Delhi', 'Delhi', 28.6139, 77.209), c('Ghaziabad', 'Uttar Pradesh', 28.6692, 77.4538), c('Noida', 'Uttar Pradesh', 28.5355, 77.391),
  c('Gurugram', 'Haryana', 28.4595, 77.0266), c('Faridabad', 'Haryana', 28.4089, 77.3178), c('Kanpur', 'Uttar Pradesh', 26.4499, 80.3319),
  c('Lucknow', 'Uttar Pradesh', 26.8467, 80.9462), c('Patna', 'Bihar', 25.5941, 85.1376), c('Varanasi', 'Uttar Pradesh', 25.3176, 82.9739),
  c('Agra', 'Uttar Pradesh', 27.1767, 78.0081), c('Ludhiana', 'Punjab', 30.901, 75.8573), c('Amritsar', 'Punjab', 31.634, 74.8723),
  c('Chandigarh', 'Chandigarh', 30.7333, 76.7794), c('Jaipur', 'Rajasthan', 26.9124, 75.7873), c('Jodhpur', 'Rajasthan', 26.2389, 73.0243),
  c('Ahmedabad', 'Gujarat', 23.0225, 72.5714), c('Surat', 'Gujarat', 21.1702, 72.8311), c('Mumbai', 'Maharashtra', 19.076, 72.8777),
  c('Pune', 'Maharashtra', 18.5204, 73.8567), c('Nagpur', 'Maharashtra', 21.1458, 79.0882), c('Bhopal', 'Madhya Pradesh', 23.2599, 77.4126),
  c('Indore', 'Madhya Pradesh', 22.7196, 75.8577), c('Raipur', 'Chhattisgarh', 21.2514, 81.6296), c('Ranchi', 'Jharkhand', 23.3441, 85.3096),
  c('Dhanbad', 'Jharkhand', 23.7957, 86.4304), c('Asansol', 'West Bengal', 23.6739, 86.9524), c('Kolkata', 'West Bengal', 22.5726, 88.3639),
  c('Bhubaneswar', 'Odisha', 20.2961, 85.8245), c('Hyderabad', 'Telangana', 17.385, 78.4867), c('Visakhapatnam', 'Andhra Pradesh', 17.6868, 83.2185),
  c('Vijayawada', 'Andhra Pradesh', 16.5062, 80.648), c('Chennai', 'Tamil Nadu', 13.0827, 80.2707), c('Bengaluru', 'Karnataka', 12.9716, 77.5946),
  c('Coimbatore', 'Tamil Nadu', 11.0168, 76.9558), c('Madurai', 'Tamil Nadu', 9.9252, 78.1198), c('Kochi', 'Kerala', 9.9312, 76.2673),
  c('Thiruvananthapuram', 'Kerala', 8.5241, 76.9366), c('Panaji', 'Goa', 15.4909, 73.8278), c('Guwahati', 'Assam', 26.1445, 91.7362),
  c('Shillong', 'Meghalaya', 25.5788, 91.8933), c('Aizawl', 'Mizoram', 23.7271, 92.7176), c('Imphal', 'Manipur', 24.817, 93.9368),
  c('Kohima', 'Nagaland', 25.6751, 94.1086), c('Agartala', 'Tripura', 23.8315, 91.2868), c('Gangtok', 'Sikkim', 27.3389, 88.6065),
  c('Itanagar', 'Arunachal Pradesh', 27.0844, 93.6053), c('Dehradun', 'Uttarakhand', 30.3165, 78.0322), c('Shimla', 'Himachal Pradesh', 31.1048, 77.1734),
  c('Srinagar', 'Jammu & Kashmir', 34.0837, 74.7973), c('Leh', 'Ladakh', 34.1526, 77.5771), c('Port Blair', 'Andaman & Nicobar', 11.6234, 92.7265),
  c('Kavaratti', 'Lakshadweep', 10.5669, 72.642), c('Puducherry', 'Puducherry', 11.9416, 79.8083),
  c('Silvassa', 'Dadra and Nagar Haveli and Daman and Diu', 20.2766, 73.0169),
];

const n = (name: string, city: string, lat: number, lon: number, note?: string): Neighborhood => ({
  id: `${city}-${name}`.toLowerCase().replace(/[^a-z]+/g, '-'), name, city, at: [lon, lat], note,
});

/** Real neighbourhoods used for quick navigation (approximate centres). */
export const NEIGHBORHOODS: Neighborhood[] = [
  n('T. Nagar', 'chennai', 13.0418, 80.2341, 'Dense commercial district'), n('Guindy', 'chennai', 13.0067, 80.2206, 'Industrial estate & transport hub'),
  n('Velachery', 'chennai', 12.9815, 80.218, 'Residential / IT corridor'), n('Pallavaram', 'chennai', 12.9675, 80.1491, 'Near airport'),
  n('Adyar', 'chennai', 13.0012, 80.2565, 'Residential, coastal'), n('Anna Nagar', 'chennai', 13.085, 80.2101, 'Residential'),
  n('Manali', 'chennai', 13.1662, 80.26, 'Petrochemical industrial area'), n('Ennore', 'chennai', 13.2146, 80.3203, 'Port & thermal power cluster'),
  n('Nungambakkam', 'chennai', 13.0569, 80.2425, 'Central business area'),
  n('Connaught Place', 'delhi', 28.6315, 77.2167), n('Anand Vihar', 'delhi', 28.6469, 77.3159, 'Bus terminal, frequent hotspot'),
  n('ITO', 'delhi', 28.6289, 77.2405, 'Major traffic junction'), n('Okhla', 'delhi', 28.5308, 77.2713, 'Industrial area'), n('Dwarka', 'delhi', 28.5921, 77.046),
  n('Bandra Kurla Complex', 'mumbai', 19.0662, 72.8656), n('Lower Parel', 'mumbai', 18.9953, 72.8296), n('Andheri', 'mumbai', 19.1197, 72.8464),
  n('Chembur', 'mumbai', 19.0522, 72.9005, 'Refinery belt nearby'),
  n('Koramangala', 'bengaluru', 12.9352, 77.6245), n('Whitefield', 'bengaluru', 12.9698, 77.75), n('Peenya', 'bengaluru', 13.0329, 77.5273, 'Industrial area'),
  n('MG Road', 'bengaluru', 12.9756, 77.6067),
  n('Park Street', 'kolkata', 22.5535, 88.352), n('Salt Lake Sector V', 'kolkata', 22.5726, 88.4339), n('HITEC City', 'hyderabad', 17.4435, 78.3772),
];

export const cityById = (id: string) => CITIES.find((x) => x.id === id);
export const INDIA_BOUNDS: [[number, number], [number, number]] = [[68.1, 6.5], [97.4, 37.1]];
