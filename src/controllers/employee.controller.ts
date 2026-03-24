import {
  getEmployeesService,
  getEmployeeByIdService,
  getMyProfileService,
  getStatBreakdownService,
} from "../services/employee.service.js";

export const getEmployees = async (req: any, res: any) => {
  try {
    const result = await getEmployeesService(req.query);

    res.json({
      success: true,
      ...result,
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const getEmployeeById = async (req: any, res: any) => {
  try {
    const result = await getEmployeeByIdService(req.params.id, req.query);

    res.json({
      success: true,
      data: result,
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const getMyProfile = async (req: any, res: any) => {
  try {
    const result = await getMyProfileService(req.user.id);

    res.json({
      success: true,
      data: result,
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const getStatBreakdown = async (req: any, res: any) => {
  try {
    const type = (req.query.type as string) || "total";
    const result = await getStatBreakdownService(type);
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};
